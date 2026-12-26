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
	nativeOutput[string]
}

// PlainText selects plain text with the given rendering options.
func PlainText(options PlainTextRendererOptions) markdown.Output[string] {
	return plainText(options, nil)
}

func plainText(options PlainTextRendererOptions, session *spi.WasmSession) markdown.Output[string] {
	job := DocumentProjection{PlainText: &DocumentProjectionPlainText{Options: options}}
	return project(job, session, decodeText)
}

// NewPlainTextRenderer opens a plain-text rendering session.
func (r *Runtime) NewPlainTextRenderer(ctx context.Context, options PlainTextRendererOptions) (*PlainTextRenderer, error) {
	session, err := r.configure(ctx, operationConfigureRenderer, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &PlainTextRenderer{session: session, nativeOutput: plainText(options, session)}, nil
}

// Render renders plain text from a validated document.
func (r *PlainTextRenderer) Render(ctx context.Context, document markdown.Document) (string, error) {
	if document == nil || !document.IsValid() {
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
