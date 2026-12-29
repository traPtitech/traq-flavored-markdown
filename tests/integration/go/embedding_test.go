package integration

import (
	"encoding/json"
	"os"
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

func TestExtractedReferences(t *testing.T) {
	const groupID = "00000000-0000-0000-0000-000000000001"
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

	if !tfm.MentionsUser(refs, "alice", []string{groupID}) || tfm.MentionsUser(refs, groupID, nil) {
		t.Fatal("group mentions must match membership, not the user ID")
	}
}
