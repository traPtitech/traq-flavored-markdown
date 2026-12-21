package traqruntime

import (
	"context"
	"errors"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// PlainTextRenderer renders an AST using the traQ PlainText policy owned by Rust.
type PlainTextRenderer struct {
	session *spi.WasmSession
	options PlainTextRendererOptions
}

// NewPlainTextRenderer opens a plain-text rendering session.
func (r *Runtime) NewPlainTextRenderer(ctx context.Context, options PlainTextRendererOptions) (*PlainTextRenderer, error) {
	session, err := r.configure(ctx, operationConfigureRenderer, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &PlainTextRenderer{session: session, options: options}, nil
}

// Output renders plain text in the parser’s processing batch.
func (r *PlainTextRenderer) Output(target *string) markdown.Output {
	if r == nil || r.session == nil {
		return spi.FailedOutput(&markdown.Error{Code: markdown.ErrorCodeDisposed, Operation: operationProjectDocument.OperationName(), Message: "processor is closed"})
	}
	return project(target, "plainText", r.options, r.session, decodeText)
}

// Render renders plain text from a validated document.
func (r *PlainTextRenderer) Render(ctx context.Context, document *markdown.Document) (string, error) {
	if !document.IsValid() {
		return "", &markdown.Error{Code: markdown.ErrorCodeInvalidDocument, Message: "document is required", Operation: operationRender.OperationName()}
	}

	var session *spi.WasmSession
	if r != nil {
		session = r.session
	}

	return spi.CallDocument(ctx, session, operationRender, document, decodeText)
}

// Close releases this rendering session.
func (r *PlainTextRenderer) Close() error {
	if r == nil {
		return nil
	}

	return r.session.Close()
}

func decodeText(raw []byte) (string, error) {
	value, err := decodeJSON[*string](raw)
	if err != nil {
		return "", err
	}

	if value == nil {
		return "", errors.New("expected plain text")
	}

	return *value, nil
}
