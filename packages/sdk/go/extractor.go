package markdown

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

// Extractor collects references and an embedding plan from a document.
type Extractor struct{ instance *binding.Instance }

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
func (e *Extractor) Extract(ctx context.Context, document *Document) (Extraction, error) {
	if !document.IsValid() {
		return Extraction{}, &Error{Code: ErrorCodeInvalidDocument, Message: "document is required", Operation: operationExtract.OperationName()}
	}

	var instance *binding.Instance
	if e != nil {
		instance = e.instance
	}

	return binding.CallDecoded(ctx, instance, operationExtract, document.JSONText(), decodeJSON[Extraction])
}
