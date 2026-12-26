package traqruntime

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// MessageExtractor collects message text, references, attachments, and citations from a document.
type MessageExtractor struct {
	session *spi.WasmSession
	nativeOutput[MessageExtraction]
}

// ExtractMessage selects message text, references, attachments, and citations.
func ExtractMessage(options MessageExtractorOptions) markdown.Output[MessageExtraction] {
	return extractMessage(options, nil)
}

func extractMessage(options MessageExtractorOptions, session *spi.WasmSession) markdown.Output[MessageExtraction] {
	job := DocumentProjection{Extract: &DocumentProjectionExtract{Options: options}}
	return project(job, session, decodeJSON[MessageExtraction])
}

// Close releases this extraction session.
func (e *MessageExtractor) Close() error {
	if e == nil {
		return nil
	}

	return e.session.Close()
}

// NewMessageExtractor opens a reference extraction session.
func (r *Runtime) NewMessageExtractor(
	ctx context.Context,
	options MessageExtractorOptions,
) (*MessageExtractor, error) {
	session, err := r.configure(ctx, operationConfigureExtractor, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &MessageExtractor{session: session, nativeOutput: extractMessage(options, session)}, nil
}

// Extract extracts message details from a validated document.
func (e *MessageExtractor) Extract(ctx context.Context, document markdown.Document) (MessageExtraction, error) {
	if document == nil || !document.IsValid() {
		return MessageExtraction{}, &markdown.Error{Code: markdown.ErrorCodeInvalidDocument, Message: "document is required", Operation: operationExtract.OperationName()}
	}

	var session *spi.WasmSession
	if e != nil {
		session = e.session
	}

	return spi.CallDocument(ctx, session, operationExtract, document, decodeJSON[MessageExtraction])
}
