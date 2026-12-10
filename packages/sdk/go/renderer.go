package markdown

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

// PlainTextRenderer renders an AST using the traQ PlainText policy owned by Rust.
type PlainTextRenderer struct{ instance *binding.Instance }

// NewPlainTextRenderer opens a plain-text rendering session.
func (r *Runtime) NewPlainTextRenderer(ctx context.Context, options PlainTextOptions) (*PlainTextRenderer, error) {
	instance, err := r.configure(ctx, operationConfigureRenderer, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &PlainTextRenderer{instance: instance}, nil
}

// Render converts a validated document to plain text.
func (r *PlainTextRenderer) Render(ctx context.Context, document *Document) (string, error) {
	if !document.IsValid() {
		return "", &Error{Code: ErrorCodeInvalidDocument, Message: "document is required", Operation: operationRender.OperationName()}
	}

	var instance *binding.Instance
	if r != nil {
		instance = r.instance
	}

	return binding.CallDecoded(ctx, instance, operationRender, document.JSONText(), decodeJSON[string])
}

// Close releases this rendering session.
func (r *PlainTextRenderer) Close() error {
	if r == nil {
		return nil
	}

	return r.instance.Close()
}
