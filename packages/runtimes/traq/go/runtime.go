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

// Close releases the runtime and all sessions.
func (r *Runtime) Close() error { return r.base().Close() }

func (r *Runtime) configure(ctx context.Context, operation spi.Operation, options any, origin string) (session *spi.WasmSession, err error) {
	defer func() { err = spi.WithOperation(err, operation.OperationName()) }()

	if len(origin) > inputBytes {
		return nil, &markdown.Error{Code: markdown.ErrorCodeResourceLimit, Resource: "input_bytes", Message: "input_bytes limit exceeded"}
	}

	if !utf8.ValidString(origin) {
		return nil, &markdown.Error{Code: markdown.ErrorCodeInvalidUTF8, Message: "origin is not valid UTF-8"}
	}

	const maxOriginBytes = 2048
	if len(origin) > maxOriginBytes {
		return nil, &markdown.Error{Code: markdown.ErrorCodeResourceLimit, Resource: "origin_bytes", Message: "origin_bytes limit exceeded"}
	}

	return r.base().OpenExtension(ctx, processingContract, operation, options)
}

func decodeJSON[T any](raw []byte) (result T, err error) {
	err = json.Unmarshal(raw, &result)
	return
}

type projectionRequest struct {
	Kind    string `json:"kind"`
	Options any    `json:"options,omitempty"`
}

type nativeOutput[T any] = markdown.Output[T]

var parserOperations = spi.ParserOperations{Prepare: operationPrepareParser, Parse: operationParsePrepared, Drop: operationDropParser}

func project[T any](kind string, options any, session *spi.WasmSession, decode func([]byte) (T, error)) markdown.Output[T] {
	return markdown.NativeOutput(processingContract, parserOperations, projectionRequest{kind, options}, session, func(_ string, raw []byte) (T, error) { return decode(raw) })
}
