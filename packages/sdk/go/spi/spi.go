// Package spi connects runtime extensions to the Markdown SDK.
package spi

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

type WasmExtension = wasm.WasmExtension
type WasmSession = wasm.WasmSession
type Operation = wasm.Operation
type Signature = wasm.Signature
type Output = wasm.Output

// FailedOutput reports a configuration error when the parser validates the batch.
func FailedOutput(err error) Output { return wasm.FailedOutput(err) }

// WithOperation annotates host validation errors with the corresponding wire operation.
func WithOperation(err error, operation string) error { return wasm.WithOperation(err, operation) }

// CallExtension invokes an extension and decodes its owned reply outside the session lock.
func CallExtension[T any](ctx context.Context, s *WasmSession, operation Operation, request string, decode func([]byte) (T, error), params ...uint64) (T, error) {
	return wasm.CallExtension(ctx, s, operation, request, decode, params...)
}

// CallDocument encodes an existing document with the target session's layout.
func CallDocument[T any](ctx context.Context, s *WasmSession, operation Operation, document *ast.Document, decode func([]byte) (T, error), params ...uint64) (T, error) {
	return wasm.CallDocument(ctx, s, operation, document, decode, params...)
}

// ProjectWasm requests a native projection. Stateless projections use a nil session.
func ProjectWasm[T any](target *T, extension WasmExtension, operation Operation, request any, session *WasmSession, decode func(source string, raw []byte) (T, error)) Output {
	return wasm.ProjectWasm(target, extension, operation, request, session, decode)
}
