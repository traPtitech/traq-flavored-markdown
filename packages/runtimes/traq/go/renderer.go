package traqruntime

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

// PlainTextRenderer renders an AST using the traQ PlainText policy owned by Rust.
type PlainTextRenderer struct{ instance *markdown.WasmSession }

// NewPlainTextRenderer opens a plain-text rendering session.
func (r *Runtime) NewPlainTextRenderer(ctx context.Context, options PlainTextOptions) (*PlainTextRenderer, error) {
	instance, err := r.configure(ctx, operationConfigureRenderer, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &PlainTextRenderer{instance: instance}, nil
}

// Render converts a validated document to plain text.
func (r *PlainTextRenderer) Render(ctx context.Context, document *markdown.Document) (string, error) {
	if !document.IsValid() {
		return "", &markdown.Error{Code: markdown.ErrorCodeInvalidDocument, Message: "document is required", Operation: operationRender.OperationName()}
	}

	var instance *markdown.WasmSession
	if r != nil {
		instance = r.instance
	}

	return markdown.CallExtension(ctx, instance, operationRender, document.JSONText(), decodeJSON[string])
}

// Close releases this rendering session.
func (r *PlainTextRenderer) Close() error {
	if r == nil {
		return nil
	}

	return r.instance.Close()
}
