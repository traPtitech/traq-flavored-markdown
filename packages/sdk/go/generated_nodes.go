// Code generated from Rust contract ownership. DO NOT EDIT.

package markdown

import (
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
)

// MutableDocument is an editable Markdown document draft.
type MutableDocument = ast.MutableDocument

// MutableNode is an editable node in a document draft.
type MutableNode = ast.MutableNode

// Span is a half-open source byte range.
type Span = ast.Span

// Payload is the interface implemented by generated node payloads.
type Payload = ast.Payload

// ValidationError provides AST validation details through errors.As.
type ValidationError = ast.ValidationError

// SourceEdit replaces a UTF-8 byte range in the authored Markdown.
type SourceEdit = ast.SourceEdit

// DecodeDocument validates and owns a JSON document.
func DecodeDocument(raw []byte) (*Document, error) {
	document, err := ast.DecodeDocument(raw, newPayload)
	return (*Document)(document), binding.DocumentError(err)
}

// NewDocument validates and snapshots a mutable draft.
func NewDocument(document *MutableDocument) (*Document, error) {
	result, err := ast.NewDocument(document, newPayload)
	return (*Document)(result), binding.DocumentError(err)
}

func newPayload(kind string) ast.Payload {
	if kind == "extensions.table_header_row" {
		kind = extensions.HeaderRowName
	}

	if value := commonmark.NewPayload(kind); value != nil {
		return value
	}

	if value := extensions.NewPayload(kind); value != nil {
		return value
	}

	if value := traq.NewPayload(kind); value != nil {
		return value
	}

	return nil
}
