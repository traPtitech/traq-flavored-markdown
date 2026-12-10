package markdown

import (
	"context"
	"encoding/json"
	"unicode/utf8"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

// Configuration validation and transport ownership are shared by processor facades.
func (r *Runtime) configure(ctx context.Context, operation binding.Operation, options any, origin string) (result *binding.Instance, err error) {
	defer func() { err = binding.WithOperation(err, operation.OperationName()) }()

	if len(origin) > inputBytes {
		return nil, &Error{Code: ErrorCodeResourceLimit, Resource: "input_bytes", Message: "input_bytes limit exceeded"}
	}

	if !utf8.ValidString(origin) {
		return nil, &Error{Code: ErrorCodeInvalidUTF8, Message: "origin is not valid UTF-8"}
	}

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
