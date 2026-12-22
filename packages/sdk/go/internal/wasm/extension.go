package wasm

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

// WasmExtension describes the exports for a named extension contract.
type WasmExtension struct {
	Name    string
	ID      string
	Exports map[string]Signature
}

// WasmSession owns an independently configured extension instance.
type WasmSession struct {
	layout   *ast.Layout
	instance *Instance
	exports  map[string]struct{}
}

func (r *Runtime) PrepareExtension(ctx context.Context, layout *ast.Layout, exports map[string]struct{}, operation Operation, config string) (*WasmSession, error) {
	instance, err := r.newInstance(ctx, operation, config, false)
	if err != nil {
		return nil, err
	}
	return &WasmSession{layout: layout, exports: exports, instance: instance}, nil
}

// Close releases the extension session.
func (s *WasmSession) Close() error {
	if s == nil {
		return nil
	}

	return s.instance.Close()
}

// CheckOpen reports whether the session can accept another call.
func (s *WasmSession) CheckOpen(ctx context.Context) error {
	var instance *Instance
	if s != nil {
		instance = s.instance
	}

	return instance.CheckOpen(ctx)
}

// CallExtension invokes a session operation and decodes its result.
func CallExtension[T any](ctx context.Context, s *WasmSession, operation Operation, request string, decode func([]byte) (T, error), params ...uint64) (result T, err error) {
	var instance *Instance
	if s != nil {
		if _, ok := s.exports[operation.Export]; !ok {
			return result, &Error{Code: "invalid_request", Operation: operation.OperationName(), Message: "operation export is outside the session contract"}
		}

		instance = s.instance
	}

	return CallDetached(ctx, instance, operation, request, decode, params...)
}

// CallDocument invokes a document consumer with the session's negotiated layout.
func CallDocument[T any](ctx context.Context, s *WasmSession, operation Operation, document ast.View, decode func([]byte) (T, error), params ...uint64) (result T, err error) {
	if s == nil {
		return result, &Error{Code: ErrorCodeDisposed, Operation: operation.OperationName(), Message: "Wasm session is closed"}
	}

	request, err := s.layout.Encode(document)
	if err != nil {
		return result, WithOperation(DocumentError(err), operation.OperationName())
	}

	return CallExtension(ctx, s, operation, request, decode, params...)
}

// CheckOwner validates the session before the grammar takes its own snapshot.
func (s *WasmSession) CheckOwner(ctx context.Context, grammar *Instance) error {
	if err := s.CheckOpen(ctx); err != nil {
		return err
	}

	if grammar == nil || s.instance.runtime != grammar.runtime {
		return failure("invalid_request", "processor and grammar belong to different runtimes")
	}

	return nil
}
