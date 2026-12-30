package traqruntime

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func embeddingPlan(t *testing.T, source string, candidates ...ReferenceEmbeddingCandidate) ReferenceEmbeddingPlan {
	t.Helper()

	targets := make([]wireReferenceEmbeddingTarget, 0, len(candidates))

	for _, candidate := range candidates {
		targets = append(targets, wireReferenceEmbeddingTarget{
			Start: candidate.Start,
			Raw:   candidate.Raw,
			Prefixes: []wireReferenceEmbeddingPrefix{{
				End: candidate.End, Count: 1,
				Name:  candidate.Name,
				Kinds: []wireReferenceKind{wireReferenceKind(candidate.Kind)},
			}},
		})
	}

	raw, err := json.Marshal(wireReferenceEmbeddingPlan{Targets: targets})
	if err != nil {
		t.Fatal(err)
	}

	plan, err := decodeEmbeddingPlan(source, raw)
	if err != nil {
		t.Fatal(err)
	}

	return plan
}

func TestEmbeddingRejectsMalformedRepliesBeforeResolution(t *testing.T) {
	const source = "@é"
	const valid = `{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["user"]}]}`

	for _, candidate := range []string{
		`{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["user","group","user"]}]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":0,"end":3,"name":"é","kinds":["user"]}]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":2,"end":3,"name":"ab","kinds":["user"]}]}`,
		`{"start":0,"raw":"@x","prefixes":[{"count":1,"end":3,"name":"é","kinds":["group"]}]}`,
		`{"start":0,"raw":"@","prefixes":[{"count":1,"end":2,"name":"é","kinds":["group"]}]}`,
		`{"start":2,"raw":"é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["group"]}]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":1,"end":4,"name":"é","kinds":["group"]}]}`,
		`{"start":0,"raw":"","prefixes":[{"count":1,"end":0,"name":"é","kinds":["group"]}]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["file"]}]}`,
		`{"start":0,"raw":"@é","prefixes":[]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":[]}]}`,
		`{"start":0,"raw":"@é","prefixes":[{"count":1,"end":3,"name":"é","kinds":["group"]},{"count":1,"end":4,"name":"a","kinds":["user"]}]}`,
		`{}`,
	} {
		raw := []byte(`{"targets":[` + valid + "," + candidate + "]}")
		plan, err := decodeEmbeddingPlan(source, raw)
		var detail *markdown.Error

		if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeTransportError || detail.Operation != "" {
			t.Errorf("expected malformed projection for %s, got %v", candidate, err)
		}

		if len(plan.Candidates()) != 0 {
			t.Fatalf("published a partial plan for %s", candidate)
		}
	}
}

func TestEmbeddingAttemptsOverlapsUntilFirstResolution(t *testing.T) {
	plan := embeddingPlan(t, "@ab @c",
		ReferenceEmbeddingCandidate{End: 2, Kind: ReferenceKindUser, Name: "a", Raw: "@a"},
		ReferenceEmbeddingCandidate{End: 3, Kind: ReferenceKindGroup, Name: "ab", Raw: "@ab"},
		ReferenceEmbeddingCandidate{Start: 4, End: 6, Kind: ReferenceKindUser, Name: "c", Raw: "@c"},
	)

	for _, test := range []struct {
		first bool
		calls []string
		want  string
	}{
		{true, []string{"a", "c"}, `!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}b @c`},
		{false, []string{"a", "ab", "c"}, `!{"type":"group","raw":"@ab","id":"00000000-0000-0000-0000-000000000001"} @c`},
	} {
		var calls []string
		result, err := plan.Apply(func(_ ReferenceKind, name string) (string, bool) {
			calls = append(calls, name)
			if name == "c" {
				return "", true
			}

			return "00000000-0000-0000-0000-000000000001", name != "a" || test.first
		})

		if err != nil || result != test.want || !reflect.DeepEqual(calls, test.calls) {
			t.Errorf("got %q after %v: %v", result, calls, err)
		}
	}
}

func TestEmbeddingUsesJavaScriptJSONEscaping(t *testing.T) {
	const source = "@R&D<>\u2028\\u2029"
	plan := embeddingPlan(t, source, ReferenceEmbeddingCandidate{
		Start: 0, End: uint32(len(source)), Raw: source, Name: "r&d<>", Kind: ReferenceKindGroup,
	})

	result, err := plan.Apply(func(ReferenceKind, string) (string, bool) {
		return "00000000-0000-0000-0000-000000000001", true
	})
	const want = `!{"type":"group","raw":"@R&D<>` + "\u2028" + `\\u2029","id":"00000000-0000-0000-0000-000000000001"}`
	if err != nil || result != want {
		t.Fatalf("got %q, %v; want %s", result, err, want)
	}
}

func TestEmbeddingErrorsRetainCodeAndOperation(t *testing.T) {
	plan := embeddingPlan(t, "@a", ReferenceEmbeddingCandidate{End: 2, Raw: "@a", Name: "a", Kind: ReferenceKindUser})

	for _, test := range []struct {
		resolve func(ReferenceKind, string) (string, bool)
		code    markdown.ErrorCode
	}{
		{code: markdown.ErrorCodeInvalidRequest},
		{resolve: func(ReferenceKind, string) (string, bool) { return "invalid", true }, code: markdown.ErrorCodeInvalidRequest},
		{resolve: func(ReferenceKind, string) (string, bool) { return "\xff", true }, code: markdown.ErrorCodeInvalidUTF8},
	} {
		_, err := plan.Apply(test.resolve)
		var detail *markdown.Error
		if !errors.As(err, &detail) || detail.Code != test.code || detail.Operation != "embedReferences" {
			t.Errorf("expected %s in embedReferences, got %v", test.code, err)
		}
	}

	if result, err := embeddingPlan(t, "@a").Apply(nil); result != "@a" || err != nil {
		t.Fatalf("empty plan: %q, %v", result, err)
	}
}

func TestMentionsUserMatchesUserOrGroup(t *testing.T) {
	const alice = "00000000-0000-0000-0000-000000000001"
	const bob = "00000000-0000-0000-0000-000000000002"
	const team = "00000000-0000-0000-0000-000000000003"
	references := References{Mentions: []string{alice}, GroupMentions: []string{team}}
	if !MentionsUser(references, alice, nil) || !MentionsUser(references, bob, []string{team}) {
		t.Fatal("missed a direct or group mention")
	}

	if MentionsUser(references, bob, []string{alice}) {
		t.Fatal("an unrelated user matched")
	}
}
