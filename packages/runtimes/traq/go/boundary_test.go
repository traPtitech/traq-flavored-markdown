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
	// Both outputs must enforce the input limit before JSON serialization.
	origin := strings.Repeat("x", inputBytes+1)

	for _, job := range []wireDocumentProjection{
		{Extract: &wireDocumentProjectionExtract{Options: MessageExtractorOptions{Origin: origin}}},
		{PlainText: &wireDocumentProjectionPlainText{Options: PlainTextRendererOptions{Origin: origin}}},
	} {
		_, err := job.request()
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

	result, err := plan.Apply(func(ReferenceKind, string) (string, bool) { return "00000000-0000-0000-0000-000000000001", true })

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
		return "00000000-0000-0000-0000-000000000001", true
	})

	if err != nil || strings.Join(seen, ",") != "a,b" || !strings.Contains(output, `"raw":"@b"`) {
		t.Fatalf("plan changed after validation: %q %+v %v", output, seen, err)
	}
}

func TestZeroAndNilResources(t *testing.T) {
	ctx := context.Background()
	var nilRuntime *Runtime

	var nilExtraction *markdown.Processor[MessageExtraction]
	var nilText *markdown.Processor[string]

	for _, resource := range []interface{ Close() error }{
		nilRuntime, &Runtime{}, nilExtraction, &markdown.Processor[MessageExtraction]{},
		nilText, &markdown.Processor[string]{},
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

	_, extractErr := nilExtraction.Process(ctx, document)
	_, renderErr := nilText.Process(ctx, document)

	for _, err := range []error{extractErr, renderErr} {
		var detail *markdown.Error
		if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
			t.Errorf("expected a disposed error, got %v", err)
		}
	}
}
