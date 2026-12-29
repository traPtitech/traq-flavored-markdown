package integration

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown"
)

func TestEmbeddingFixtures(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)

	raw, err := os.ReadFile("../../fixtures/traq/embedding.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures struct {
		Identities map[tfm.ReferenceKind]map[string]string
		Cases      []struct {
			Source   string
			Expected string
		}
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	if len(fixtures.Cases) == 0 {
		t.Fatal("missing reference embedding fixtures")
	}

	resolve := func(kind tfm.ReferenceKind, name string) (string, bool) {
		id, ok := fixtures.Identities[kind][name]
		return id, ok
	}

	grammar := compileGrammar(t, runtime, tfm.V1())
	embedding := tfm.PlanReferenceEmbedding()
	parser := withOutput(t, grammar, embedding)
	restore := withOutput(t, grammar, tfm.UnembedReferences())

	for _, fixture := range fixtures.Cases {
		plan, err := parser.Parse(ctx, fixture.Source)
		if err != nil {
			t.Fatal(err)
		}

		if plan.Source() != fixture.Source {
			t.Fatalf("plan source %q, expected %q", plan.Source(), fixture.Source)
		}

		actual, err := plan.Apply(resolve)

		if err != nil {
			t.Fatal(err)
		}

		if actual != fixture.Expected {
			t.Errorf("source %q\ngot  %s\nwant %s", fixture.Source, actual, fixture.Expected)
		}

		if source, err := restore.Parse(ctx, actual); err != nil || source != fixture.Source {
			t.Fatalf("restoring %q: got %q, %v", fixture.Source, source, err)
		}
	}

	const reference = `!{"type":"user","raw":"@a","id":"dfdff0c9-5de0-46ee-9721-2525e8bb3d44"}`

	type references struct {
		source string
		plan   tfm.ReferenceEmbeddingPlan
	}

	output := tfm.Combine(tfm.UnembedReferences(), embedding,
		func(source string, plan tfm.ReferenceEmbeddingPlan) (references, error) {
			return references{source, plan}, nil
		})

	result, err := withOutput(t, grammar, output).Parse(ctx, "**"+reference+"** @a")
	if err != nil || result.source != "**@a** @a" {
		t.Fatalf("restored source %q: %v", result.source, err)
	}

	var candidates []tfm.ReferenceEmbeddingCandidate = result.plan.Candidates()
	if len(candidates) != 2 {
		t.Fatalf("embedding plan %+v", result.plan)
	}
}

func TestMentionIdentities(t *testing.T) {
	raw, err := os.ReadFile("../../fixtures/traq/reference-ids.json")
	if err != nil {
		t.Fatal(err)
	}

	var cases []struct {
		ID        string
		Canonical *string
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}

	if len(cases) == 0 {
		t.Fatal("missing reference IDs")
	}

	for _, fixture := range cases {
		other := fixture.ID
		valid := fixture.Canonical != nil
		if valid {
			other = *fixture.Canonical
		}

		for _, pair := range [][2]string{{fixture.ID, other}, {other, fixture.ID}} {
			stored, query := pair[0], pair[1]
			refs := tfm.References{Mentions: []string{stored}, GroupMentions: []string{stored}}

			if tfm.MentionsUser(refs, query, nil) != valid {
				t.Errorf("direct mention %q, user %q: want %t", stored, query, valid)
			}

			if tfm.MentionsUser(refs, "", []string{"invalid", query}) != valid {
				t.Errorf("group mention %q, membership %q: want %t", stored, query, valid)
			}
		}
	}
}

func TestExtractedReferences(t *testing.T) {
	const groupID = "ABCDEF01-1234-4567-8123-123456789ABC"
	const source = `!{"type":"group","raw":"@team","id":"` + groupID + `"}`
	grammar := compileGrammar(t, newRuntime(t), tfm.V1())
	parser := withOutput(t, grammar, tfm.ExtractMessage(tfm.MessageExtractorOptions{}))
	message, err := parser.ParseInline(t.Context(), source)
	if err != nil {
		t.Fatal(err)
	}

	refs := message.References
	want := tfm.EmbeddedInfo{Type: tfm.EmbeddedKindGroup, Raw: "@team", ID: groupID}
	if len(refs.Embeddings) != 1 || refs.Embeddings[0] != want {
		t.Fatalf("unexpected embeddings: %+v", refs.Embeddings)
	}

	if len(refs.GroupMentions) != 1 || refs.GroupMentions[0] != strings.ToLower(groupID) {
		t.Fatalf("unexpected group mentions: %+v", refs.GroupMentions)
	}

	const userID = "00000000-0000-0000-0000-000000000003"
	if !tfm.MentionsUser(refs, userID, []string{groupID}) || tfm.MentionsUser(refs, groupID, nil) {
		t.Fatal("group mentions must match membership, not the user ID")
	}
}
