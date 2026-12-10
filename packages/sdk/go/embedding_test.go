package markdown

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"
)

func TestEmbeddingFixtures(t *testing.T) {
	ctx := context.Background()
	wasm, err := os.ReadFile("../dist/parser.wasm")

	if err != nil {
		t.Fatal(err)
	}

	runtime, err := NewRuntime(ctx, wasm)

	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()

	extractor, err := runtime.NewExtractor(ctx, ExtractorOptions{})

	if err != nil {
		t.Fatal(err)
	}

	raw, err := os.ReadFile("../tests/fixtures/embedding.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures [][2]string

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	identities := map[ReferenceKind]map[string]string{
		"user": {
			"a":                                "dfdff0c9-5de0-46ee-9721-2525e8bb3d44",
			"takashi_trap":                     "dfdff0c9-5de0-46ee-9721-2525e8bb3d45",
			"takashi_trape":                    "dfdff0c9-5de0-46ee-9721-2525e8bb3d46",
			"very_long_long_long_long_lo_name": "dfdff0c9-5de0-46ee-9721-2525e8bb3d47",
		},
		"group": {
			"okあok":         "dfabf0c9-5de0-46ee-9721-2525e8bb3d45",
			"takashi_trapo": "dfabf0c9-5de0-46ee-9721-2525e8bb3d46",
			"a\"}":          "dfabf0c9-5de0-46ee-9721-2525e8bb3d45",
		},
		"channel": {
			"a": "ea452867-553b-4808-a14f-a47ee0009ee6",
		},
	}

	resolve := func(kind ReferenceKind, name string) (string, bool) {
		id, ok := identities[kind][name]
		return id, ok
	}

	parser, err := runtime.NewParser(ctx, GrammarTraqV1)

	if err != nil {
		t.Fatal(err)
	}

	for _, fixture := range fixtures {
		document, err := parser.Parse(ctx, fixture[0])

		if err != nil {
			t.Fatal(err)
		}

		output, err := extractor.Extract(ctx, document)

		if err != nil {
			t.Fatal(err)
		}

		actual, err := EmbedReferences(fixture[0], output.ReferenceEmbedding, resolve)

		if err != nil {
			t.Fatal(err)
		}

		if actual != fixture[1] {
			t.Errorf("source %q\ngot  %s\nwant %s", fixture[0], actual, fixture[1])
		}
	}
}

func TestEmbeddingUsesJavaScriptJSONEscaping(t *testing.T) {
	const source = "@R&D<>"
	plan := ReferenceEmbeddingPlan{Candidates: []ReferenceEmbeddingCandidate{
		{Start: 0, End: uint32(len(source)), Raw: source, Name: "r&d<>", Kind: ReferenceKindGroup},
	}}

	result, err := EmbedReferences(source, plan, func(ReferenceKind, string) (string, bool) {
		return "a&b<c>\u2028\\u2029", true
	})
	const want = `!{"type":"group","raw":"@R&D<>","id":"a&b<c>` + "\u2028" + `\\u2029"}`
	if err != nil || result != want {
		t.Fatalf("got %q, %v; want %s", result, err, want)
	}
}

func TestEmbeddingErrorsRetainCodeAndOperation(t *testing.T) {
	plan := ReferenceEmbeddingPlan{Candidates: []ReferenceEmbeddingCandidate{
		{Start: 0, End: 2, Raw: "@a", Name: "a", Kind: ReferenceKindUser},
	}}
	for _, test := range []struct {
		source  string
		resolve func(ReferenceKind, string) (string, bool)
		code    ErrorCode
	}{
		{source: "@a", code: ErrorCodeInvalidRequest},
		{source: "\xff", code: ErrorCodeInvalidUTF8},
		{source: "@a", resolve: func(ReferenceKind, string) (string, bool) { return "\xff", true }, code: ErrorCodeInvalidUTF8},
	} {
		_, err := EmbedReferences(test.source, plan, test.resolve)
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != test.code || detail.Operation != "embedReferences" {
			t.Errorf("source %q: expected %s in embedReferences, got %v", test.source, test.code, err)
		}
	}

	if result, err := EmbedReferences("@a", ReferenceEmbeddingPlan{}, nil); result != "@a" || err != nil {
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
