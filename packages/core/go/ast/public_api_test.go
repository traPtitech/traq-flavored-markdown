package ast_test

import (
	"errors"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

type customPayload struct{}

func (*customPayload) NodePayload() {}

func (*customPayload) NodeStructure() ast.NodeStructure {
	return ast.NodeStructure{Role: "inline", Children: ast.ChildStructure{Kind: "leaf"}}
}

var _ ast.StructuredPayload = (*customPayload)(nil)

func TestSourceValidationUtilities(t *testing.T) {
	const source = "\u00e9"
	if err := ast.ValidateSource(source); err != nil {
		t.Fatal(err)
	}

	if err := ast.ValidateSource("\xff"); !errors.Is(err, ast.ErrInvalidUTF8) {
		t.Fatalf("expected invalid UTF-8, got %v", err)
	}

	if !ast.IsBoundary(source, 0) || ast.IsBoundary(source, 1) || !ast.IsBoundary(source, 2) || ast.IsBoundary(source, 3) {
		t.Fatal("incorrect UTF-8 boundaries")
	}
}
