package traqruntime

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// MessageExtractor collects message text, references, attachments, and citations from a document.
type MessageExtractor struct {
	session *spi.WasmSession
	options MessageExtractorOptions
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

	return &MessageExtractor{session: session, options: options}, nil
}

// Output extracts message details in the parser’s processing batch.
func (e *MessageExtractor) Output(target *MessageExtraction) markdown.Output {
	if e == nil || e.session == nil {
		return spi.FailedOutput(&markdown.Error{Code: markdown.ErrorCodeDisposed, Operation: operationProjectDocument.OperationName(), Message: "processor is closed"})
	}
	return project(target, "extract", e.options, e.session, decodeJSON[MessageExtraction])
}

// Extract extracts message details from a validated document.
func (e *MessageExtractor) Extract(ctx context.Context, document *markdown.Document) (MessageExtraction, error) {
	if !document.IsValid() {
		return MessageExtraction{}, &markdown.Error{Code: markdown.ErrorCodeInvalidDocument, Message: "document is required", Operation: operationExtract.OperationName()}
	}

	var session *spi.WasmSession
	if e != nil {
		session = e.session
	}

	return spi.CallDocument(ctx, session, operationExtract, document, decodeJSON[MessageExtraction])
}
