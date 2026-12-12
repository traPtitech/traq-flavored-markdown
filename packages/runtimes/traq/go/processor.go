package traqruntime

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

// ProcessedDocument contains the original AST and its native processing results.
type ProcessedDocument struct {
	Document   *markdown.Document `json:"document"`
	Extraction Extraction         `json:"extraction"`
	PlainText  string             `json:"plainText"`
}

// Processor parses Markdown and produces reference and text output in one call.
type Processor struct {
	instance *markdown.WasmSession
	runtime  *markdown.Runtime
}

type processorConfiguration struct {
	Grammar markdown.GrammarConfiguration `json:"grammar"`
	Options ProcessorOptions              `json:"options"`
}

// NewProcessor compiles a caller-provided grammar and opens a processing session.
func (r *Runtime) NewProcessor(ctx context.Context, source markdown.GrammarSource, options ProcessorOptions) (*Processor, error) {
	config := processorConfiguration{Grammar: markdown.Configuration(source), Options: options}
	instance, err := r.configure(ctx, operationConfigureProcessor, config, options.Origin)
	if err != nil {
		return nil, err
	}

	return &Processor{instance: instance, runtime: r.Runtime}, nil
}

const (
	parseDocumentMode uint64 = iota
	parseInlineMode
)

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
	var instance *markdown.WasmSession
	if p != nil {
		instance = p.instance
	}

	return markdown.CallExtension(ctx, instance, operationProcess, source, func(raw []byte) (*ProcessedDocument, error) {
		return decodeProcessed(raw, p.runtime.DecodeDocument)
	}, mode)
}

func decodeProcessed(raw []byte, decodeDocument func([]byte) (*markdown.Document, error)) (*ProcessedDocument, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}

	if len(fields) != 3 || fields["document"] == nil || fields["extraction"] == nil || fields["plainText"] == nil {
		return nil, fmt.Errorf("expected document, extraction and plainText")
	}

	document, err := decodeDocument(fields["document"])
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
