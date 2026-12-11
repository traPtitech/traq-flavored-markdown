// Package markdown selects traQ presets and pairs them with the distributed Wasm.
package markdown

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
)

// Runtime owns the compiled Wasm module and its sessions.
type Runtime struct{ runtime *binding.Runtime }

// Parser parses Markdown using a selected grammar preset.
type Parser struct{ instance *binding.Instance }

// NewRuntime compiles a compatible Markdown Wasm artifact.
func NewRuntime(ctx context.Context, wasm []byte) (*Runtime, error) {
	runtime, err := binding.NewRuntime(
		ctx,
		wasm,
		binding.Artifact{
			ContractID:  contractID,
			InputBytes:  inputBytes,
			SourceBytes: documentLimits.SourceBytes,
			OutputBytes: outputBytes,
			MemoryPages: memoryPages,
			Exports:     abiExports,
			DecodeError: decodeWireError,
		},
	)
	if err != nil {
		return nil, err
	}

	return &Runtime{runtime: runtime}, nil
}

// Close releases the runtime and all sessions.
func (r *Runtime) Close() error {
	return r.binding().Close()
}

func (r *Runtime) binding() *binding.Runtime {
	if r == nil {
		return nil
	}

	return r.runtime
}

// Close releases this parser session.
func (p *Parser) Close() error {
	if p == nil {
		return nil
	}

	return p.instance.Close()
}

// NewParser opens a parser for preset.
func (r *Runtime) NewParser(ctx context.Context, preset GrammarPresetID) (*Parser, error) {
	instance, err := r.binding().NewInstance(ctx, operationConfigure, string(preset))
	if err != nil {
		return nil, err
	}

	return &Parser{instance: instance}, nil
}

// Parse parses source as a Markdown document.
func (p *Parser) Parse(ctx context.Context, source string) (*Document, error) {
	return p.parse(ctx, source, parseDocumentMode)
}

// ParseInline parses source without block syntax.
func (p *Parser) ParseInline(ctx context.Context, source string) (*Document, error) {
	return p.parse(ctx, source, parseInlineMode)
}

const (
	parseDocumentMode uint64 = iota
	parseInlineMode
)

func (p *Parser) parse(ctx context.Context, source string, mode uint64) (*Document, error) {
	var instance *binding.Instance
	if p != nil {
		instance = p.instance
	}

	return binding.CallDecoded(ctx, instance, operationParse, source, DecodeDocument, mode)
}
