package traqruntime

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestConfigurationBoundsBeforeEncodingAndInstantiation(t *testing.T) {
	// A zero Runtime has no Wasm host. Oversized options must fail before using it.
	runtime := &Runtime{}
	origin := strings.Repeat("x", inputBytes+1)
	_, extractorErr := runtime.NewMessageExtractor(context.Background(), MessageExtractorOptions{Origin: origin})
	_, rendererErr := runtime.NewPlainTextRenderer(context.Background(), PlainTextRendererOptions{Origin: origin})

	for _, err := range []error{extractorErr, rendererErr} {
		var detail *markdown.Error

		if !errors.As(err, &detail) || detail.Code != "resource_limit" || detail.Resource != "input_bytes" ||
			detail.Limit == nil || *detail.Limit != inputBytes || detail.Actual == nil || *detail.Actual != uint32(len(origin)) {
			t.Fatalf("expected bounded configuration failure, got %v", err)
		}
	}
}

func TestEmbeddingPreservesSourceBytes(t *testing.T) {
	source := "\ufeff@é\r\n\x00"
	plan := embeddingPlan(t, source, ReferenceEmbeddingCandidate{Kind: ReferenceKindUser, Name: "é", Raw: "@é", Start: 3, End: 6})
	unchanged, err := embeddingPlan(t, source).Apply(func(ReferenceKind, string) (string, bool) { t.Fatal("unexpected resolver"); return "", false })

	if err != nil || unchanged != source {
		t.Fatalf("no-op %q %v", unchanged, err)
	}

	result, err := plan.Apply(func(ReferenceKind, string) (string, bool) { return "caller-defined-id", true })

	if err != nil || !strings.HasPrefix(result, "\ufeff!{") || !strings.HasSuffix(result, "\r\n\x00") {
		t.Fatalf("%q %v", result, err)
	}
}

func TestEmbeddingResolverCannotChangeValidatedPlan(t *testing.T) {
	plan := embeddingPlan(t, "@a @b",
		ReferenceEmbeddingCandidate{Kind: ReferenceKindUser, Name: "a", Raw: "@a", Start: 0, End: 2},
		ReferenceEmbeddingCandidate{Kind: ReferenceKindUser, Name: "b", Raw: "@b", Start: 3, End: 5},
	)

	var seen []string

	output, err := plan.Apply(func(_ ReferenceKind, name string) (string, bool) {
		seen = append(seen, name)
		plan.Candidates()[1].End = 1000
		plan.Candidates()[1].Name = "changed"
		return name, true
	})

	if err != nil || strings.Join(seen, ",") != "a,b" || !strings.Contains(output, `"id":"b"`) {
		t.Fatalf("plan changed after validation: %q %+v %v", output, seen, err)
	}
}

func TestZeroAndNilResources(t *testing.T) {
	ctx := context.Background()
	var nilRuntime *Runtime

	var nilExtractor *MessageExtractor
	var nilRenderer *PlainTextRenderer

	for _, resource := range []interface{ Close() error }{
		nilRuntime, &Runtime{}, nilExtractor, &MessageExtractor{},
		nilRenderer, &PlainTextRenderer{},
	} {
		if err := resource.Close(); err != nil {
			t.Fatal(err)
		}
	}

	runtime, err := NewRuntime(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()

	grammar, err := runtime.Compile(ctx, traqprofile.V1())
	if err != nil {
		t.Fatal(err)
	}

	defer grammar.Close()

	parser, err := grammar.WithOutput(ctx, markdown.AST())
	if err != nil {
		t.Fatal(err)
	}

	defer parser.Close()
	document, err := parser.Parse(ctx, "")
	if err != nil {
		t.Fatal(err)
	}

	_, extractErr := nilExtractor.Extract(ctx, document)
	_, renderErr := nilRenderer.Render(ctx, document)
	for _, err := range []error{extractErr, renderErr} {
		var detail *markdown.Error
		if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
			t.Errorf("expected a disposed error, got %v", err)
		}
	}
}
