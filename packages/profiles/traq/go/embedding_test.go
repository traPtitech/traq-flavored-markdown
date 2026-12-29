package traqprofile

import (
	"errors"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestEmbeddingOwnsCandidates(t *testing.T) {
	candidates := []ReferenceEmbeddingCandidate{
		{End: 2, Kind: ReferenceKindUser, Name: "a", Raw: "@a"},
	}

	plan, err := BindReferenceEmbedding("@a", candidates)
	if err != nil {
		t.Fatal(err)
	}

	candidates[0].Name = "changed"
	plan.Candidates()[0].Raw = "changed"
	result, err := plan.Apply(func(_ ReferenceKind, name string) (string, bool) {
		return "00000000-0000-0000-0000-000000000001", name == "a"
	})

	if err != nil || result != `!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}` {
		t.Fatalf("plan changed after validation: %q %v", result, err)
	}
}

func TestEmbeddingRejectsInvalidSourceAndLookups(t *testing.T) {
	_, err := BindReferenceEmbedding("\xff", nil)
	var detail *markdown.Error

	if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeInvalidUTF8 {
		t.Fatalf("expected an invalid source error, got %v", err)
	}

	for _, candidate := range []ReferenceEmbeddingCandidate{
		{End: 2, Kind: ReferenceKindUser, Name: "\xff", Raw: "@a"},
		{End: 2, Kind: "file", Name: "a", Raw: "@a"},
	} {
		if _, err := BindReferenceEmbedding("@a", []ReferenceEmbeddingCandidate{candidate}); err == nil {
			t.Fatalf("accepted invalid candidate %+v", candidate)
		}
	}
}

func TestEmbeddingRequiresSourceOrderBeforeResolution(t *testing.T) {
	first := ReferenceEmbeddingCandidate{End: 2, Kind: ReferenceKindUser, Name: "a", Raw: "@a"}
	second := ReferenceEmbeddingCandidate{Start: 3, End: 5, Kind: ReferenceKindUser, Name: "b", Raw: "@b"}

	if _, err := BindReferenceEmbedding("@a @b", []ReferenceEmbeddingCandidate{second, first}); err == nil {
		t.Fatal("accepted a reversed embedding plan")
	}
}

func TestEmbeddingTriesAlternativesInOrderUntilOneSucceeds(t *testing.T) {
	candidates := []ReferenceEmbeddingCandidate{
		{End: 5, Kind: ReferenceKindUser, Name: "a日", Raw: "@a日"},
		{End: 5, Kind: ReferenceKindGroup, Name: "a日", Raw: "@a日"},
		{End: 2, Kind: ReferenceKindUser, Name: "a", Raw: "@a"},
	}

	plan, err := BindReferenceEmbedding("@a日", candidates)
	if err != nil {
		t.Fatal(err)
	}

	var tried []ReferenceKind

	result, err := plan.Apply(func(kind ReferenceKind, name string) (string, bool) {
		tried = append(tried, kind)
		return "00000000-0000-0000-0000-000000000001", kind == ReferenceKindGroup
	})

	if err != nil || result != `!{"type":"group","raw":"@a日","id":"00000000-0000-0000-0000-000000000001"}` {
		t.Fatalf("unexpected embedding: %q %v", result, err)
	}

	if len(tried) != 2 || tried[0] != ReferenceKindUser || tried[1] != ReferenceKindGroup {
		t.Fatalf("unexpected lookups: %v", tried)
	}
}
