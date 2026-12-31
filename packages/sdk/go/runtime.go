// Package markdown runs composed Markdown grammars in Wasm.
//
// Applications compile grammars and prepare outputs through [Runtime].
//
// # Runtime implementations
//
// Use [NativeOutput] to add projections and [Runtime.OpenExtension] for
// standalone sessions. The spi package defines the Wasm contracts for both.
package markdown

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Runtime owns the compiled Wasm module and its sessions.
type Runtime struct {
	runtime    *binding.Runtime
	codec      *binding.Handle[documentCodec]
	catalog    json.RawMessage
	limits     ast.Limits
	extensions negotiatedExtensions
}

// CompiledGrammar shares one grammar among independently prepared parsers.
type CompiledGrammar struct {
	session *binding.Handle[grammarSession]
}

type documentCodec struct {
	layout   *ast.Layout
	payloads PayloadFactory
}

type grammarSession struct {
	instance *binding.Instance
	owner    *Runtime
	*documentCodec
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

	result := &Runtime{}
	codec := &documentCodec{payloads: options.Payloads}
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
				return result.negotiate(raw, requested, codec)
			},
		},
	)
	if err != nil {
		return nil, err
	}

	result.codec, err = binding.Bind(&runtime.Scope, codec)
	if err != nil {
		return nil, errors.Join(err, runtime.Close())
	}

	result.runtime = runtime
	return result, nil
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

// Close releases the grammar and all parsers sharing its Wasm instance.
func (g *CompiledGrammar) Close() error {
	if g == nil {
		return nil
	}

	if session := g.session.Load(); session != nil {
		return session.instance.Close()
	}

	return nil
}

// Compile opens a shared Wasm instance for a grammar.
func (r *Runtime) Compile(ctx context.Context, grammar Grammar) (*CompiledGrammar, error) {
	instance, err := r.configure(ctx, operationConfigureGrammar, grammar.Configuration())
	if err != nil {
		return nil, binding.WithOperation(err, "compile")
	}

	return r.bindGrammar(instance)
}

func (r *Runtime) documentCodec() (*documentCodec, error) {
	var codec *documentCodec
	if r != nil {
		codec = r.codec.Load()
	}

	if codec == nil {
		return nil, &Error{Code: ErrorCodeDisposed, Message: "runtime is closed"}
	}

	return codec, nil
}

func (r *Runtime) bindGrammar(instance *binding.Instance) (*CompiledGrammar, error) {
	codec, err := r.documentCodec()
	if err != nil {
		return nil, binding.WithOperation(err, "compile")
	}

	session, err := binding.Bind(&instance.Scope, &grammarSession{
		instance:      instance,
		owner:         r,
		documentCodec: codec,
	})
	if err != nil {
		return nil, binding.WithOperation(err, "compile")
	}

	return &CompiledGrammar{session: session}, nil
}
