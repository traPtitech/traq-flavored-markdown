package markdown

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

func TestNegotiatesArtifactLimits(t *testing.T) {
	runtime := &Runtime{extensions: make(negotiatedExtensions)}
	metadata := fmt.Sprintf(`{
		"contractId": "custom",
		"layout": [],
		"protocolId": %q,
		"catalog": {"groups":[],"plugins":[],"rules":[],"pluginExports":[],"orders":[]},
		"limits": {
			"inputBytes": 512,
			"outputBytes": 1024,
			"memoryBytes": 65536,
			"document": {"sourceBytes": 256, "payloadBytes": 1024, "nodes": 10, "depth": 4}
		}
	}`, protocolID)

	contract, err := runtime.negotiate([]byte(metadata), nil, &documentCodec{})
	if err != nil {
		t.Fatal(err)
	}

	want := binding.MessageLimits{InputBytes: 512, SourceBytes: 256, OutputBytes: 1024}
	if contract.Limits == nil || *contract.Limits != want {
		t.Fatalf("expected artifact limits %+v, got %+v", want, contract.Limits)
	}
}

func TestSDKSourceErrors(t *testing.T) {
	source, err := NewSourceText("é")
	if err != nil {
		t.Fatal(err)
	}

	_, sliceErr := source.Slice(Span{Start: 1, End: 2})
	_, replaceErr := source.Replace([]SourceEdit{{Span: Span{End: 2}, Text: "\xff"}})
	_, boundaryErr := source.Replace([]SourceEdit{{Span: Span{Start: 1, End: 2}}})
	_, overlapErr := source.Replace([]SourceEdit{{Span: Span{End: 2}}, {Span: Span{End: 2}}})

	for _, check := range []struct {
		err  error
		code ErrorCode
		path string
		span Span
	}{
		{sliceErr, ErrorCodeInvalidDocument, "$.span", Span{Start: 1, End: 2}},
		{replaceErr, ErrorCodeInvalidUTF8, "$.edits[0].text", Span{End: 2}},
		{boundaryErr, ErrorCodeInvalidEdit, "$.edits[0].span", Span{Start: 1, End: 2}},
		{overlapErr, ErrorCodeInvalidEdit, "$.edits[1].span", Span{End: 2}},
	} {
		var detail *Error
		var validation *ValidationError
		if !errors.As(check.err, &detail) || detail.Code != check.code || !errors.As(check.err, &validation) {
			t.Fatalf("expected SDK error %s with AST details, got %v", check.code, check.err)
		}

		if detail.Path != check.path || detail.Span == nil || *detail.Span != check.span {
			t.Errorf("expected %s at %+v, got %#v", check.path, check.span, detail)
		}
	}
}

func TestSourceEditingIsIndependentOfDocumentLimits(t *testing.T) {
	limit := ast.DefaultLimits().SourceBytes
	raw := strings.Repeat("é", limit/2+1)
	source, err := NewSourceText(raw)
	if err != nil {
		t.Fatal(err)
	}

	last, err := source.Slice(Span{Start: uint32(limit), End: uint32(len(raw))})
	if err != nil || last != "é" {
		t.Fatalf("unexpected last character %q: %v", last, err)
	}

	err = ast.ValidateSource(raw)
	var detail *ast.ValidationError
	if !errors.As(err, &detail) || detail.Resource != "source_bytes" ||
		detail.Limit == nil || *detail.Limit != uint32(limit) || detail.Actual == nil || *detail.Actual != uint32(len(raw)) {
		t.Fatalf("expected source byte diagnostics, got %#v", err)
	}

	if _, err := NewSourceText("\xff"); !errors.Is(err, ast.ErrInvalidUTF8) {
		t.Fatalf("expected invalid UTF-8, got %v", err)
	}
}

func TestZeroAndNilResources(t *testing.T) {
	ctx := context.Background()
	var nilRuntime *Runtime
	var nilGrammar *CompiledGrammar
	var nilParser *Parser[Document]

	for _, resource := range []interface{ Close() error }{
		nilRuntime, &Runtime{}, nilGrammar, &CompiledGrammar{}, nilParser, &Parser[Document]{},
	} {
		if err := resource.Close(); err != nil {
			t.Fatal(err)
		}
	}

	_, constructErr := nilRuntime.Compile(ctx, Grammar{})
	_, prepareErr := nilGrammar.WithOutput(ctx, AST())
	_, parseErr := nilParser.Parse(ctx, "")

	for operation, err := range map[string]error{"compile": constructErr, "withOutput": prepareErr, "parse": parseErr} {
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed || detail.Operation != operation {
			t.Errorf("expected a disposed error for %s, got %#v", operation, err)
		}
	}
}
