package traqruntime

import (
	"context"
	"encoding/json"
	"unicode/utf8"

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

func (r *Runtime) configure(ctx context.Context, operation spi.Operation, options any, origin string) (session *spi.WasmSession, err error) {
	defer func() { err = spi.WithOperation(err, operation.OperationName()) }()

	if err := validateOrigin(origin); err != nil {
		return nil, err
	}

	return r.base().OpenExtension(ctx, processingContract, operation, options)
}

func validateOrigin(origin string) error {
	if len(origin) > inputBytes {
		return spi.ResourceLimit("input_bytes", inputBytes, len(origin))
	}

	if !utf8.ValidString(origin) {
		return &markdown.Error{Code: markdown.ErrorCodeInvalidUTF8, Message: "origin is not valid UTF-8"}
	}

	if len(origin) > maxOriginBytes {
		return spi.ResourceLimit("origin_bytes", maxOriginBytes, len(origin))
	}

	return nil
}

func decodeJSON[T any](raw []byte) (result T, err error) {
	err = json.Unmarshal(raw, &result)
	return
}

type nativeOutput[T any] = markdown.Output[T]

var outputOperations = spi.OutputOperations{
	Parser:    spi.ParserOperations{Prepare: operationPrepareParser, Parse: operationParsePrepared, Drop: operationDropParser},
	Processor: spi.ProcessorOperations{Configure: operationConfigureProcessor, Process: operationProcess},
}

// Validate before encoding/json can replace invalid UTF-8 with U+FFFD.
func (job DocumentProjection) request() (any, error) {
	switch {
	case job.PlainText != nil:
		return job, validateOrigin(job.PlainText.Options.Origin)
	case job.Extract != nil:
		return job, validateOrigin(job.Extract.Options.Origin)
	default:
		return job, nil
	}
}

func project[T any](job DocumentProjection, session *spi.WasmSession, decode func([]byte) (T, error)) markdown.Output[T] {
	return markdown.NativeOutput(processingContract, outputOperations, job.request, session, func(_ string, raw []byte) (T, error) { return decode(raw) })
}
