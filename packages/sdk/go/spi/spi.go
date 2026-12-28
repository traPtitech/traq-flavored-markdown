// Package spi connects runtime extensions to the Markdown SDK.
package spi

import (
	"context"
	"math"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

type WasmExtension = wasm.WasmExtension
type WasmSession = wasm.WasmSession
type Operation = wasm.Operation
type Signature = wasm.Signature
type ParserOperations = wasm.ParserOperations
type ProcessorOperations = wasm.ProcessorOperations

// OutputOperations identify the extension's source and existing-document entry points.
type OutputOperations struct {
	Parser    ParserOperations
	Processor ProcessorOperations
}

// WithOperation annotates host validation errors with the corresponding wire operation.
func WithOperation(err error, operation string) error { return wasm.WithOperation(err, operation) }

// ResourceLimit reports a configured bound and the measured size of an extension input.
func ResourceLimit(name string, maximum, actual int) error {
	if name == "" || maximum < 0 || uint64(maximum) > math.MaxUint32 || actual < 0 {
		return &wasm.Error{Code: "invalid_request", Message: "invalid resource limit details"}
	}

	return wasm.ResourceLimit(name, maximum, uint64(actual))
}

// CallExtension invokes an extension and decodes its owned reply outside the session lock.
func CallExtension[T any](ctx context.Context, s *WasmSession, operation Operation, request string, decode func([]byte) (T, error), params ...uint64) (T, error) {
	return wasm.CallExtension(ctx, s, operation, request, decode, params...)
}

// CallDocument encodes an existing document with the target session's layout.
func CallDocument[T any](ctx context.Context, s *WasmSession, operation Operation, document ast.View, decode func([]byte) (T, error), params ...uint64) (T, error) {
	return wasm.CallDocument(ctx, s, operation, document, decode, params...)
}
