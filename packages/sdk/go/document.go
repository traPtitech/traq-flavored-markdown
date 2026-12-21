package markdown

import (
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

type Document = ast.Document
type Node = ast.Node
type Span = ast.Span
type Payload = ast.Payload
type ValidationError = ast.ValidationError
type SourceEdit = ast.SourceEdit

// PayloadFactory constructs the caller's typed payload for a wire node kind.
type PayloadFactory func(kind string) Payload

// CombinePayloadFactories finds a node kind in the caller's selected plugins.
func CombinePayloadFactories(factories ...PayloadFactory) PayloadFactory {
	selected := append([]PayloadFactory(nil), factories...)
	return func(kind string) Payload {
		for _, factory := range selected {
			if factory != nil {
				if payload := factory(kind); payload != nil {
					return payload
				}
			}
		}

		return nil
	}
}

// PayloadAs reads a detached value of the registered payload type. A different type returns false.
func PayloadAs[T any](node Node) (T, bool, error) { return ast.PayloadAs[T](node) }

// SourceText indexes UTF-8 offsets in the authored Markdown.
type SourceText ast.SourceText

// NewSourceText validates the authored UTF-8 source and prepares byte edits.
func NewSourceText(source string) (SourceText, error) {
	text, err := ast.NewSourceText(source)
	return SourceText(text), binding.DocumentError(err)
}

// String returns the original Markdown.
func (s SourceText) String() string { return ast.SourceText(s).String() }

// Slice returns the text within a UTF-8 byte range.
func (s SourceText) Slice(span Span) (string, error) {
	text, err := ast.SourceText(s).Slice(span)
	return text, binding.DocumentError(err)
}

// Replace applies ordered, disjoint edits to the original source.
func (s SourceText) Replace(edits []SourceEdit) (string, error) {
	text, err := ast.SourceText(s).Replace(edits)
	return text, binding.DocumentError(err)
}

type DocumentLimits = ast.Limits
