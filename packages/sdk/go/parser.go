// Package markdown runs composed Markdown grammars in Wasm.
package markdown

import (
	"context"
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Runtime owns the compiled Wasm module and its sessions.
type Runtime struct {
	runtime    *binding.Runtime
	payloads   PayloadFactory
	layout     *ast.Layout
	catalog    json.RawMessage
	limits     ast.Limits
	extensions negotiatedExtensions
}

// Parser parses Markdown using a compiled grammar.
type Parser struct {
	instance    *binding.Instance
	payloads    PayloadFactory
	layout      *ast.Layout
	sourceBytes int
	extensions  negotiatedExtensions
}

type RuntimeOptions struct {
	// ExpectedContractID pins a profile's complete Wasm contract when set.
	ExpectedContractID string
	Payloads           PayloadFactory
	Extensions         []spi.WasmExtension
}

// NewRuntime compiles a compatible Markdown Wasm artifact.
func NewRuntime(ctx context.Context, wasm []byte, options RuntimeOptions) (*Runtime, error) {
	if options.Payloads == nil {
		return nil, &Error{Code: ErrorCodeInvalidRequest, Message: "a payload factory is required"}
	}

	requested, err := extensionRegistry(options.Extensions)
	if err != nil {
		return nil, err
	}

	result := &Runtime{payloads: options.Payloads, extensions: make(negotiatedExtensions)}
	runtime, err := binding.NewRuntime(
		ctx,
		wasm,
		binding.Artifact{
			ContractID:  options.ExpectedContractID,
			InputBytes:  maxMessageBytes,
			SourceBytes: ast.DefaultLimits().SourceBytes,
			OutputBytes: maxMessageBytes,
			MemoryPages: maxWasmMemoryPages,
			Exports:     abiExports,
			DecodeError: decodeWireError,
			Negotiate: func(raw []byte) (binding.NegotiatedContract, error) {
				return result.negotiate(raw, requested)
			},
		},
	)
	if err != nil {
		return nil, err
	}

	result.runtime = runtime
	return result, nil
}

func (r *Runtime) negotiate(raw []byte, requested map[string]spi.WasmExtension) (binding.NegotiatedContract, error) {
	var metadata struct {
		ContractID string
		ProtocolID string
		Extensions map[string]string
		Catalog    json.RawMessage
		Layout     json.RawMessage
		SourceText ast.SourceTextLayout
		Limits     struct {
			InputBytes  int
			OutputBytes int
			MemoryBytes int
			Document    ast.Limits
		}
	}

	if json.Unmarshal(raw, &metadata) != nil || metadata.ProtocolID != protocolID {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "Wasm parser protocol does not match this SDK"}
	}

	limits := metadata.Limits
	document := limits.Document
	if limits.InputBytes <= 0 || limits.OutputBytes <= 0 ||
		limits.MemoryBytes <= 0 || limits.MemoryBytes > maxWasmMemoryPages*wasmPageBytes ||
		limits.MemoryBytes%wasmPageBytes != 0 ||
		document.SourceBytes <= 0 || document.PayloadBytes <= 0 || document.Nodes <= 0 || document.Depth <= 0 {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "Invalid Wasm limits"}
	}

	if _, err := decodeJSON[GrammarCatalog](metadata.Catalog); err != nil {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid Wasm grammar catalog", Cause: err}
	}

	selected, err := r.selectExtensions(metadata.ContractID, metadata.Extensions, requested)
	if err != nil {
		return binding.NegotiatedContract{}, err
	}

	layout, err := ast.CompileLayout(metadata.Layout, ast.LayoutOptions{SourceText: metadata.SourceText, Limits: document})
	if err != nil {
		return binding.NegotiatedContract{}, &Error{Code: ErrorCodeContractMismatch, Message: "invalid TFMB layout", Cause: err}
	}

	r.layout = layout
	r.catalog = metadata.Catalog
	r.limits = layout.Limits()
	selected.Limits = &binding.MessageLimits{
		InputBytes:  limits.InputBytes,
		SourceBytes: r.limits.SourceBytes,
		OutputBytes: limits.OutputBytes,
	}

	return selected, nil
}

// Capabilities describes the grammar, document limits and negotiated extensions.
type Capabilities struct {
	Catalog    GrammarCatalog
	Limits     ast.Limits
	extensions negotiatedExtensions
}

func (c Capabilities) Supports(extension spi.WasmExtension) bool {
	_, ok := c.extensions.lookup(extension)
	return ok
}

func (r *Runtime) Capabilities() Capabilities {
	if r == nil {
		return Capabilities{}
	}
	catalog, _ := decodeJSON[GrammarCatalog](r.catalog)
	return Capabilities{Catalog: catalog, Limits: r.limits, extensions: r.extensions}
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

// NewParser compiles a grammar source and opens a parser session.
func (r *Runtime) NewParser(ctx context.Context, grammar Grammar) (*Parser, error) {
	instance, err := r.configure(ctx, operationConfigureGrammar, grammar.Configuration())
	if err != nil {
		return nil, err
	}

	return &Parser{instance: instance, layout: r.layout, payloads: r.payloads, sourceBytes: r.limits.SourceBytes, extensions: r.extensions}, nil
}

// Parse returns an owned document that survives Close.
func (p *Parser) Parse(ctx context.Context, source string) (*Document, error) {
	return p.parse(ctx, source, parseDocumentMode)
}

// ParseInline parses just the inline grammar.
func (p *Parser) ParseInline(ctx context.Context, source string) (*Document, error) {
	return p.parse(ctx, source, parseInlineMode)
}

const (
	parseDocumentMode uint64 = iota
	parseInlineMode
)

func (p *Parser) parse(ctx context.Context, source string, mode uint64) (*Document, error) {
	parsed, err := p.parseFrame(ctx, source, mode, operationParse)
	if err != nil {
		return nil, err
	}

	return parsed.document, nil
}

func (p *Parser) parseFrame(ctx context.Context, source string, mode uint64, operation binding.Operation) (*ParsedSyntax, error) {
	var instance *binding.Instance

	if p != nil {
		instance = p.instance
	}

	reply, err := binding.CallDecoded(ctx, instance, operation, source, func(raw []byte) (parseReply, error) {
		if operation.Result == "syntax" {
			return p.readParseReply(raw, source, documentWithSyntax, nil)
		}

		frame, err := p.readDocument(raw, source)
		return parseReply{frame: frame}, err
	}, mode)
	if err != nil {
		return nil, err
	}

	parsed, err := p.bindDocument(ctx, reply)
	return parsed, binding.WithOperation(err, operation.OperationName())
}

func (p *Parser) bindDocument(ctx context.Context, reply parseReply) (*ParsedSyntax, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	document, err := reply.frame.Bind(p.payloads)
	if err != nil {
		return nil, binding.DocumentError(err)
	}

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	return &ParsedSyntax{document: document, syntax: reply.syntax}, nil
}
