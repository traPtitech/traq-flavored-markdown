package traqruntime

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

// Extractor collects references and an embedding plan from a document.
type Extractor struct{ instance *markdown.WasmSession }

// Close releases this extraction session.
func (e *Extractor) Close() error {
	if e == nil {
		return nil
	}

	return e.instance.Close()
}

// NewExtractor opens a reference extraction session.
func (r *Runtime) NewExtractor(
	ctx context.Context,
	options ExtractorOptions,
) (*Extractor, error) {
	instance, err := r.configure(ctx, operationConfigureExtractor, options, options.Origin)
	if err != nil {
		return nil, err
	}

	return &Extractor{instance: instance}, nil
}

// Extract collects references from a validated document.
func (e *Extractor) Extract(ctx context.Context, document *markdown.Document) (Extraction, error) {
	if !document.IsValid() {
		return Extraction{}, &markdown.Error{Code: markdown.ErrorCodeInvalidDocument, Message: "document is required", Operation: operationExtract.OperationName()}
	}

	var instance *markdown.WasmSession
	if e != nil {
		instance = e.instance
	}

	return markdown.CallExtension(ctx, instance, operationExtract, document.JSONText(), decodeJSON[Extraction])
}
