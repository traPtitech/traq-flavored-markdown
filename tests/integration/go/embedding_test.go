package integration

import (
	"encoding/json"
	"os"
	"testing"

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

	var fixtures [][2]string

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	identities := map[traqruntime.ReferenceKind]map[string]string{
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

	resolve := func(kind traqruntime.ReferenceKind, name string) (string, bool) {
		id, ok := identities[kind][name]
		return id, ok
	}

	grammar := compileGrammar(t, runtime, traqGrammar)
	embedding := traqruntime.PlanReferenceEmbedding()
	parser := withOutput(t, grammar, embedding)

	for _, fixture := range fixtures {
		plan, err := parser.Parse(ctx, fixture[0])
		if err != nil {
			t.Fatal(err)
		}

		if plan.Source() != fixture[0] {
			t.Fatalf("plan source %q, expected %q", plan.Source(), fixture[0])
		}

		actual, err := plan.Apply(resolve)

		if err != nil {
			t.Fatal(err)
		}

		if actual != fixture[1] {
			t.Errorf("source %q\ngot  %s\nwant %s", fixture[0], actual, fixture[1])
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
