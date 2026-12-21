package traqruntime

import (
	"errors"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestEmbeddingUsesJavaScriptJSONEscaping(t *testing.T) {
	const source = "@R&D<>"
	plan := ReferenceEmbeddingPlan{source: source, candidates: []ReferenceEmbeddingCandidate{
		{Start: 0, End: uint32(len(source)), Raw: source, Name: "r&d<>", Kind: ReferenceKindGroup},
	}}

	result, err := plan.Apply(func(ReferenceKind, string) (string, bool) {
		return "a&b<c>\u2028\\u2029", true
	})
	const want = `!{"type":"group","raw":"@R&D<>","id":"a&b<c>` + "\u2028" + `\\u2029"}`
	if err != nil || result != want {
		t.Fatalf("got %q, %v; want %s", result, err, want)
	}
}

func TestEmbeddingErrorsRetainCodeAndOperation(t *testing.T) {
	plan := ReferenceEmbeddingPlan{source: "@a", candidates: []ReferenceEmbeddingCandidate{
		{Start: 0, End: 2, Raw: "@a", Name: "a", Kind: ReferenceKindUser},
	}}
	for _, test := range []struct {
		source  string
		resolve func(ReferenceKind, string) (string, bool)
		code    markdown.ErrorCode
	}{
		{source: "@a", code: markdown.ErrorCodeInvalidRequest},
		{source: "\xff", code: markdown.ErrorCodeInvalidUTF8},
		{source: "@a", resolve: func(ReferenceKind, string) (string, bool) { return "\xff", true }, code: markdown.ErrorCodeInvalidUTF8},
	} {
		plan.source = test.source
		_, err := plan.Apply(test.resolve)
		var detail *markdown.Error
		if !errors.As(err, &detail) || detail.Code != test.code || detail.Operation != "embedReferences" {
			t.Errorf("source %q: expected %s in embedReferences, got %v", test.source, test.code, err)
		}
	}

	if result, err := (ReferenceEmbeddingPlan{source: "@a"}).Apply(nil); result != "@a" || err != nil {
		t.Fatalf("empty plan: %q, %v", result, err)
	}
}

func TestMentionsUserMatchesUserOrGroup(t *testing.T) {
	references := References{Mentions: []string{"alice"}, GroupMentions: []string{"team"}}
	if !MentionsUser(references, "alice", nil) || !MentionsUser(references, "bob", []string{"team"}) {
		t.Fatal("missed a direct or group mention")
	}

	if MentionsUser(references, "bob", []string{"other"}) {
		t.Fatal("an unrelated user matched")
	}
}
