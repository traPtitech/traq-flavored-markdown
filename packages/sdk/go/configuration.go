package markdown

import (
	"context"
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

func (r *Runtime) configure(ctx context.Context, operation binding.Operation, options any) (result *binding.Instance, err error) {
	defer func() { err = binding.WithOperation(err, operation.OperationName()) }()

	config, err := json.Marshal(options)
	if err != nil {
		return nil, &Error{Code: ErrorCodeInvalidRequest, Message: "Invalid configuration input", Cause: err}
	}

	return r.binding().NewInstance(ctx, operation, string(config))
}

func decodeJSON[T any](raw []byte) (result T, err error) {
	err = json.Unmarshal(raw, &result)
	return
}
