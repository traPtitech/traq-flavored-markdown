package markdown

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

func TestDocumentLimitsMatchGeneratedNativeContract(t *testing.T) {
	if actual := ast.DefaultLimits(); actual != documentLimits {
		t.Fatalf("Go document limits %+v differ from native contract %+v", actual, documentLimits)
	}
}

func TestConfigurationBoundsBeforeEncodingAndInstantiation(t *testing.T) {
	// A zero Runtime has no Wasm host. Oversized options must fail before using it.
	runtime := &Runtime{}
	origin := strings.Repeat("x", inputBytes+1)
	_, extractorErr := runtime.NewExtractor(context.Background(), ExtractorOptions{Origin: origin})
	_, rendererErr := runtime.NewPlainTextRenderer(context.Background(), PlainTextOptions{Origin: origin})

	for _, err := range []error{extractorErr, rendererErr} {
		var detail *Error

		if !errors.As(err, &detail) || detail.Code != "resource_limit" || detail.Resource != "input_bytes" {
			t.Fatalf("expected bounded configuration failure, got %v", err)
		}
	}
}

func TestSharedDocumentStructuralContract(t *testing.T) {
	raw, err := os.ReadFile("../../../tests/fixtures/document-structure.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures []struct {
		Name     string          `json:"name"`
		Valid    bool            `json:"valid"`
		Document json.RawMessage `json:"document"`
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	for _, fixture := range fixtures {
		t.Run(fixture.Name, func(t *testing.T) {
			_, err := DecodeDocument(fixture.Document)

			if (err == nil) != fixture.Valid {
				t.Fatalf("valid=%t: %v", fixture.Valid, err)
			}
		})
	}
}

func TestValidatedSnapshotsAcrossConsumers(t *testing.T) {
	ctx := context.Background()
	runtime, err := NewBundledRuntime(ctx)

	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()
	parser, err := runtime.NewParser(ctx, GrammarTraqV1)

	if err != nil {
		t.Fatal(err)
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, PlainTextOptions{})

	if err != nil {
		t.Fatal(err)
	}

	extractor, err := runtime.NewExtractor(ctx, ExtractorOptions{})

	if err != nil {
		t.Fatal(err)
	}

	validated, err := parser.Parse(ctx, "**é😀**")

	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		text, err := renderer.Render(ctx, validated)

		if err != nil || text != "é😀" {
			t.Fatalf("%q %v", text, err)
		}

		result, err := extractor.Extract(ctx, validated)

		if err != nil || result.MessageText != "**é😀**" {
			t.Fatalf("%+v %v", result, err)
		}
	}

	snapshot, err := parser.Parse(ctx, "original")

	if err != nil {
		t.Fatal(err)
	}

	mutable, err := snapshot.ToMutable()

	if err != nil {
		t.Fatal(err)
	}

	mutable.Source = ""
	mutable.Children[0].Span.End = 0

	if text, err := renderer.Render(ctx, snapshot); err != nil || text != "original" {
		t.Fatalf("snapshot: %q %v", text, err)
	}

	if _, err := parser.Parse(ctx, string([]byte{0xff})); err == nil {
		t.Fatal("accepted invalid UTF-8")
	} else {
		var typed *Error

		if !errors.As(err, &typed) || typed.Code != "invalid_utf8" {
			t.Fatal(err)
		}
	}

	if _, err := parser.Parse(ctx, "reusable"); err != nil {
		t.Fatal(err)
	}

	if _, err := runtime.NewExtractor(ctx, ExtractorOptions{Origin: strings.Repeat("x", 2049)}); err == nil {
		t.Fatal("accepted resource excess")
	} else {
		var typed *Error

		if !errors.As(err, &typed) || typed.Code != "resource_limit" || typed.Resource != "origin_bytes" {
			t.Fatal(err)
		}
	}
}

func TestEmbeddingPreservesSourceBytesAndPreflightsCandidates(t *testing.T) {
	source := "\ufeff@é\r\n\x00"
	plan := ReferenceEmbeddingPlan{Candidates: []ReferenceEmbeddingCandidate{{Kind: ReferenceKindUser, Name: "é", Raw: "@é", Start: 3, End: 6}}}
	unchanged, err := EmbedReferences(source, ReferenceEmbeddingPlan{}, func(ReferenceKind, string) (string, bool) { t.Fatal("unexpected resolver"); return "", false })

	if err != nil || unchanged != source {
		t.Fatalf("no-op %q %v", unchanged, err)
	}

	result, err := EmbedReferences(source, plan, func(ReferenceKind, string) (string, bool) { return "caller-defined-id", true })

	if err != nil || !strings.HasPrefix(result, "\ufeff!{") || !strings.HasSuffix(result, "\r\n\x00") {
		t.Fatalf("%q %v", result, err)
	}

	plan.Candidates = append(plan.Candidates, ReferenceEmbeddingCandidate{Kind: ReferenceKindUser, Raw: "bad", Start: 4, End: 99})
	calls := 0

	if _, err := EmbedReferences(source, plan, func(ReferenceKind, string) (string, bool) { calls++; return "id", true }); err == nil || calls != 0 {
		t.Fatalf("malformed candidate passed resolver: %v, calls=%d", err, calls)
	}

	plan.Candidates = plan.Candidates[:1]

	if _, err := EmbedReferences(source, plan, func(ReferenceKind, string) (string, bool) { return string([]byte{0xff}), true }); err == nil {
		t.Fatal("accepted lossy identifier")
	}
}

func TestEmbeddingResolverCannotChangeValidatedPlan(t *testing.T) {
	plan := ReferenceEmbeddingPlan{Candidates: []ReferenceEmbeddingCandidate{
		{Kind: ReferenceKindUser, Name: "a", Raw: "@a", Start: 0, End: 2},
		{Kind: ReferenceKindUser, Name: "b", Raw: "@b", Start: 3, End: 5},
	}}

	var seen []string

	output, err := EmbedReferences("@a @b", plan, func(_ ReferenceKind, name string) (string, bool) {
		seen = append(seen, name)
		plan.Candidates[1].End = 1000
		plan.Candidates[1].Name = "changed"
		return name, true
	})

	if err != nil || strings.Join(seen, ",") != "a,b" || !strings.Contains(output, `"id":"b"`) {
		t.Fatalf("plan changed after validation: %q %+v %v", output, seen, err)
	}
}

func TestSDKSourceErrors(t *testing.T) {
	source, err := NewSourceText("é")
	if err != nil {
		t.Fatal(err)
	}

	_, sliceErr := source.Slice(Span{Start: 1, End: 2})
	_, replaceErr := source.Replace([]SourceEdit{{Span: Span{End: 2}, Text: "\xff"}})
	for _, check := range []struct {
		err  error
		code ErrorCode
	}{{sliceErr, ErrorCodeInvalidDocument}, {replaceErr, ErrorCodeInvalidUTF8}} {
		var detail *Error
		var validation *ValidationError
		if !errors.As(check.err, &detail) || detail.Code != check.code || !errors.As(check.err, &validation) {
			t.Errorf("expected SDK error %s with AST details, got %v", check.code, check.err)
		}
	}
}

func TestZeroAndNilResources(t *testing.T) {
	ctx := context.Background()
	var nilRuntime *Runtime
	var nilParser *Parser
	var nilExtractor *Extractor
	var nilProcessor *Processor
	var nilRenderer *PlainTextRenderer

	for _, resource := range []interface{ Close() error }{
		nilRuntime, &Runtime{}, nilParser, &Parser{}, nilExtractor, &Extractor{},
		nilProcessor, &Processor{}, nilRenderer, &PlainTextRenderer{},
	} {
		if err := resource.Close(); err != nil {
			t.Fatal(err)
		}
	}

	document, err := NewDocument(&MutableDocument{})
	if err != nil {
		t.Fatal(err)
	}

	_, constructErr := nilRuntime.NewParser(ctx, GrammarTraqV1)
	_, parseErr := nilParser.Parse(ctx, "")
	_, extractErr := nilExtractor.Extract(ctx, document)
	_, processErr := nilProcessor.Process(ctx, "")
	_, renderErr := nilRenderer.Render(ctx, document)
	for _, err := range []error{constructErr, parseErr, extractErr, processErr, renderErr} {
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
			t.Errorf("expected a disposed error, got %v", err)
		}
	}
}

func TestGrammarPresetIDs(t *testing.T) {
	if !IsGrammarPresetID(string(GrammarTraqV1)) || !IsGrammarPresetID(string(GrammarCommonMark)) {
		t.Fatal("a generated preset is missing from the catalog")
	}

	if IsGrammarPresetID("") || IsGrammarPresetID("traq.unknown") {
		t.Fatal("an unknown preset matched")
	}
}
