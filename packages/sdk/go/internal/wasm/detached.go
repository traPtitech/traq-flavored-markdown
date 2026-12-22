package wasm

import "context"

// CallDetached transfers ownership of the reply before invoking a caller-provided decoder.
// A decoder may call this session again or close the runtime.
func CallDetached[T any](ctx context.Context, instance *Instance, operation Operation, input string, decode func([]byte) (T, error), args ...uint64) (result T, err error) {
	raw, err := instance.Call(ctx, operation, input, args...)
	if err != nil {
		return result, err
	}

	result, err = decode(raw)
	if err == nil {
		err = ctx.Err()
	}

	if err != nil {
		var zero T
		return zero, WithOperation(err, operation.OperationName())
	}
	return result, nil
}
