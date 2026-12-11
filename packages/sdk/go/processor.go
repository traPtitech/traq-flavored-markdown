package markdown

import (
	"context"
	"encoding/json"
	"fmt"
	"unicode/utf8"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

// ProcessedDocument contains the original AST and its native processing results.
type ProcessedDocument struct {
	Document   *Document  `json:"document"`
	Extraction Extraction `json:"extraction"`
	PlainText  string     `json:"plainText"`
}

// Processor parses Markdown and produces reference and text output in one call.
type Processor struct{ instance *binding.Instance }

// NewProcessor opens a processing session for preset.
func (r *Runtime) NewProcessor(ctx context.Context, preset GrammarPresetID, options ProcessorOptions) (*Processor, error) {
	if !utf8.ValidString(string(preset)) {
		return nil, binding.WithOperation(&Error{Code: ErrorCodeInvalidUTF8, Message: "preset is not valid UTF-8"}, operationConfigureProcessor.OperationName())
	}

	config := processorConfiguration{Preset: string(preset), Options: options}
	instance, err := r.configure(ctx, operationConfigureProcessor, config, options.Origin)
	if err != nil {
		return nil, err
	}

	return &Processor{instance}, nil
}

// Close releases this processing session.
func (p *Processor) Close() error {
	if p == nil {
		return nil
	}

	return p.instance.Close()
}

// Process parses and processes a Markdown document.
func (p *Processor) Process(ctx context.Context, source string) (*ProcessedDocument, error) {
	return p.process(ctx, source, parseDocumentMode)
}

// ProcessInline parses and processes Markdown without block syntax.
func (p *Processor) ProcessInline(ctx context.Context, source string) (*ProcessedDocument, error) {
	return p.process(ctx, source, parseInlineMode)
}

func (p *Processor) process(ctx context.Context, source string, mode uint64) (*ProcessedDocument, error) {
	var instance *binding.Instance
	if p != nil {
		instance = p.instance
	}

	return binding.CallDecoded(ctx, instance, operationProcess, source, decodeProcessed, mode)
}

func decodeProcessed(raw []byte) (*ProcessedDocument, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}

	if len(fields) != 3 || fields["document"] == nil || fields["extraction"] == nil || fields["plainText"] == nil {
		return nil, fmt.Errorf("expected document, extraction and plainText")
	}

	document, err := DecodeDocument(fields["document"])
	if err != nil {
		return nil, err
	}

	extraction, err := decodeJSON[Extraction](fields["extraction"])
	if err != nil {
		return nil, err
	}

	text, err := decodeJSON[*string](fields["plainText"])
	if err != nil {
		return nil, err
	}

	if text == nil {
		return nil, fmt.Errorf("plainText must be a string")
	}

	return &ProcessedDocument{document, extraction, *text}, nil
}
