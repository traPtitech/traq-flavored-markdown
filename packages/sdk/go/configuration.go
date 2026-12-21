package markdown

import (
	"context"
	"encoding/json"

	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

func (r *Runtime) configure(ctx context.Context, operation binding.Operation, options any) (result *binding.Instance, err error) {
	defer func() { err = binding.WithOperation(err, operation.OperationName()) }()

	config, err := marshalConfig(options)
	if err != nil {
		return nil, err
	}
	return r.binding().NewInstance(ctx, operation, config)
}

func marshalConfig(options any) (string, error) {
	config, err := json.Marshal(options)
	if err != nil {
		return "", &Error{Code: ErrorCodeInvalidRequest, Message: "Invalid configuration input", Cause: err}
	}

	return string(config), nil
}

func decodeJSON[T any](raw []byte) (result T, err error) {
	err = json.Unmarshal(raw, &result)
	return
}
