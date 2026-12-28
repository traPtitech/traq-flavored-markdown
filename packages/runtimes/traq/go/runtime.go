package traqruntime

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Runtime binds traQ processing to a Markdown runtime.
type Runtime struct {
	sdk *markdown.Runtime
}

var processingContract = spi.WasmExtension{Name: processingExtensionName, ID: processingExtensionID}

// AttachProcessing binds an SDK runtime registered with ProcessingExtension.
func AttachProcessing(runtime *markdown.Runtime) *Runtime { return &Runtime{sdk: runtime} }

func (r *Runtime) base() *markdown.Runtime {
	if r == nil {
		return nil
	}

	return r.sdk
}

// Capabilities describes the selected artifact.
type Capabilities struct {
	Catalog    markdown.GrammarCatalog
	Limits     markdown.DocumentLimits
	Processing bool
}

func (r *Runtime) Capabilities() Capabilities {
	c := r.base().Capabilities()
	return Capabilities{Catalog: c.Catalog, Limits: c.Limits, Processing: c.Supports(processingContract)}
}

func (r *Runtime) Compile(ctx context.Context, grammar markdown.Grammar) (*markdown.CompiledGrammar, error) {
	return r.base().Compile(ctx, grammar)
}

// Prepare creates an independent processor for existing documents.
func (r *Runtime) Prepare[T any](ctx context.Context, output markdown.OutputSource[T]) (*markdown.Processor[T], error) {
	return r.base().Prepare(ctx, output)
}

// Close releases the runtime and all sessions.
func (r *Runtime) Close() error { return r.base().Close() }
