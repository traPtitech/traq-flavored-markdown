package integration

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestEmbeddingFixtures(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)

	raw, err := os.ReadFile("../../fixtures/traq/embedding.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures struct {
		Identities map[traqruntime.ReferenceKind]map[string]string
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

	resolve := func(kind traqruntime.ReferenceKind, name string) (string, bool) {
		id, ok := fixtures.Identities[kind][name]
		return id, ok
	}

	grammar := compileGrammar(t, runtime, traqprofile.V1())
	embedding := traqruntime.PlanReferenceEmbedding()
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
		plan   traqruntime.ReferenceEmbeddingPlan
	}

	output := markdown.Combine(traqruntime.UnembedReferences(), embedding,
		func(source string, plan traqruntime.ReferenceEmbeddingPlan) (references, error) {
			return references{source, plan}, nil
		})

	result, err := withOutput(t, grammar, output).Parse(ctx, "**"+reference+"** @a")
	if err != nil || result.source != "**@a** @a" {
		t.Fatalf("restored source %q: %v", result.source, err)
	}

	if len(result.plan.Candidates()) != 2 {
		t.Fatalf("embedding plan %+v", result.plan)
	}
}
