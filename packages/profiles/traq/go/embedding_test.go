package traqprofile

import (
	"errors"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func singleTarget(c ReferenceEmbeddingCandidate) ReferenceEmbeddingTarget {
	return ReferenceEmbeddingTarget{Start: c.Start, Raw: c.Raw, Prefixes: []ReferenceEmbeddingPrefix{
		{End: c.End, Count: 1, Name: c.Name, Kinds: []ReferenceKind{c.Kind}},
	}}
}

func TestEmbeddingOwnsPrefixes(t *testing.T) {
	kinds := []ReferenceKind{ReferenceKindUser, ReferenceKindGroup}
	prefixes := []ReferenceEmbeddingPrefix{{End: 3, Count: 2, Name: "ab", Kinds: kinds}}
	targets := []ReferenceEmbeddingTarget{{Raw: "@ab", Prefixes: prefixes}}
	plan, err := BindReferenceEmbedding("@ab", targets)
	if err != nil {
		t.Fatal(err)
	}

	targets[0].Raw = "changed"
	prefixes[0].Name = "changed"
	kinds[0] = ReferenceKindGroup

	candidates := plan.Candidates()
	if len(candidates) != 4 || candidates[2].Raw != "@a" {
		t.Fatalf("invalid candidates: %+v", candidates)
	}

	candidates[2].Raw = "changed"
	result, err := plan.Apply(func(_ ReferenceKind, name string) (string, bool) {
		return "00000000-0000-0000-0000-000000000001", name == "a"
	})

	if err != nil || result != `!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}b` {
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
		if _, err := BindReferenceEmbedding("@a", []ReferenceEmbeddingTarget{singleTarget(candidate)}); err == nil {
			t.Fatalf("accepted invalid candidate %+v", candidate)
		}
	}
}

func TestEmbeddingRequiresSourceOrderBeforeResolution(t *testing.T) {
	first := ReferenceEmbeddingCandidate{End: 2, Kind: ReferenceKindUser, Name: "a", Raw: "@a"}
	second := ReferenceEmbeddingCandidate{Start: 3, End: 5, Kind: ReferenceKindUser, Name: "b", Raw: "@b"}

	if _, err := BindReferenceEmbedding("@a @b", []ReferenceEmbeddingTarget{singleTarget(second), singleTarget(first)}); err == nil {
		t.Fatal("accepted a reversed embedding plan")
	}
}

func TestEmbeddingTriesAlternativesInOrderUntilOneSucceeds(t *testing.T) {
	prefixes := []ReferenceEmbeddingPrefix{
		{End: 5, Count: 1, Name: "a日", Kinds: []ReferenceKind{ReferenceKindUser, ReferenceKindGroup}},
		{End: 2, Count: 1, Name: "a", Kinds: []ReferenceKind{ReferenceKindUser}},
	}

	plan, err := BindReferenceEmbedding("@a日", []ReferenceEmbeddingTarget{{Raw: "@a日", Prefixes: prefixes}})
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
