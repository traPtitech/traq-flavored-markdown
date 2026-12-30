package wasm

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"unicode/utf8"

	"github.com/tetratelabs/wazero/api"
)

// Call executes an operation and returns its validated reply envelope's success value.
func (i *Instance) Call(ctx context.Context, operation Operation, input string, args ...uint64) (json.RawMessage, error) {
	return CallDecoded(ctx, i, operation, input, func(raw []byte) (json.RawMessage, error) {
		return raw, nil
	}, args...)
}

// CallDecoded validates the success value before another request can enter the session.
func CallDecoded[T any](ctx context.Context, i *Instance, operation Operation, input string, decode func([]byte) (T, error), args ...uint64) (result T, err error) {
	defer func() { err = WithOperation(err, operation.OperationName()) }()

	if err := i.lockOpen(ctx); err != nil {
		return result, err
	}

	defer i.unlock()

	raw, err := i.callConfigured(ctx, operation, input, args...)
	if err != nil {
		return result, err
	}

	return decodeSuccess(i, raw, decode)
}

// Traps and canceled executions discard the module but preserve the grammar.
func (i *Instance) callConfigured(ctx context.Context, operation Operation, input string, args ...uint64) (json.RawMessage, error) {
	if i.module == nil {
		if err := i.open(ctx); err != nil {
			return nil, i.poison(err)
		}
	}

	return i.call(ctx, operation, input, args...)
}

func (i *Instance) lockOpen(ctx context.Context) (err error) {
	if i == nil || i.gate == nil {
		return failure(ErrorCodeDisposed, "Wasm instance is closed")
	}

	select {
	case i.gate <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}

	defer func() {
		if err != nil {
			<-i.gate
		}
	}()

	if err := ctx.Err(); err != nil {
		return err
	}

	if i.runtime == nil {
		return failure(ErrorCodeDisposed, "Wasm instance is closed")
	}

	r := i.runtime
	r.mu.RLock()
	if r.runtime == nil || i.closed {
		r.mu.RUnlock()
		return failure(ErrorCodeDisposed, "Wasm session is closed")
	}

	return nil
}

func (i *Instance) unlock() {
	i.runtime.mu.RUnlock()
	<-i.gate
}

type trap struct{ error }

func (t trap) Unwrap() error { return t.error }

func (i *Instance) poison(err error) error {
	err = withCloseError(err, i.closeModule())

	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return err
	}

	var trapped trap
	if errors.As(err, &trapped) {
		return causedFailure(ErrorCodeTransportError, err)
	}

	i.detach()

	var typed *Error
	if errors.As(err, &typed) {
		return err
	}

	return causedFailure(ErrorCodeTransportError, err)
}

func (i *Instance) call(ctx context.Context, operation Operation, input string, args ...uint64) (json.RawMessage, error) {
	if i.module.IsClosed() {
		return nil, failure(ErrorCodeDisposed, "Wasm instance is closed")
	}

	if len(args) != len(operation.Params) {
		return nil, failure("invalid_request", "wrong operation argument count")
	}

	artifact := i.runtime.artifact
	signature, ok := artifact.Exports[operation.Export]
	if !ok || len(signature.Params) != len(args) {
		return nil, failure("invalid_request", "unsupported operation")
	}

	for _, arg := range args {
		if arg > math.MaxUint32 {
			return nil, failure("invalid_request", "operation argument is outside i32")
		}
	}

	limit, resourceName := artifact.InputBytes, "input_bytes"
	if operation.Input == "text" && !operation.Configuration && artifact.SourceBytes > 0 && artifact.SourceBytes <= limit {
		limit, resourceName = artifact.SourceBytes, "source_bytes"
	}

	if len(input) > limit {
		return nil, ResourceLimit(resourceName, limit, uint64(len(input)))
	}

	if operation.Input != "document" && !utf8.ValidString(input) {
		return nil, failure("invalid_utf8", "input is not valid UTF-8")
	}

	pointer, err := invoke(ctx, i.module, "input_ptr", uint64(len(input)))
	if err != nil {
		return nil, i.poison(err)
	}

	if pointer == 0 {
		return nil, i.poison(failure(ErrorCodeTransportError, "Wasm rejected bounded input allocation"))
	}

	if !i.module.Memory().Write(pointer, []byte(input)) {
		return nil, i.poison(failure(ErrorCodeTransportError, "invalid Wasm input range"))
	}

	length, err := invoke(ctx, i.module, operation.Export, args...)
	if err != nil {
		return nil, i.poison(err)
	}

	if length == 0 || uint64(length) > uint64(artifact.OutputBytes) {
		return nil, i.poison(failure(ErrorCodeTransportError, "invalid Wasm output length"))
	}

	pointer, err = invoke(ctx, i.module, "output_ptr")
	if err != nil {
		return nil, i.poison(err)
	}

	output, ok := i.module.Memory().Read(pointer, length)
	if !ok {
		return nil, i.poison(failure(ErrorCodeTransportError, "invalid Wasm output range"))
	}

	result, err := decodeReply(output, operation, artifact.ContractID, artifact.DecodeError)
	var typed *Error
	if err != nil && (!errors.As(err, &typed) || typed.Code == ErrorCodeTransportError || typed.Code == ErrorCodeContractMismatch) {
		return nil, i.poison(err)
	}

	return result, err
}

func invoke(ctx context.Context, module api.Module, name string, args ...uint64) (uint32, error) {
	function := module.ExportedFunction(name)
	if function == nil {
		return 0, failure(ErrorCodeTransportError, "missing Wasm export: "+name)
	}

	values, err := function.Call(ctx, args...)
	if err != nil {
		if ctx.Err() != nil {
			return 0, ctx.Err()
		}

		return 0, trap{err}
	}

	if len(values) != 1 || values[0] > math.MaxUint32 {
		return 0, failure(ErrorCodeTransportError, "invalid Wasm result: "+name)
	}

	return uint32(values[0]), nil
}
