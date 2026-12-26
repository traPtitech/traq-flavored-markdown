package integration

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

var traqGrammar = traqprofile.V1()

func newRuntime(t *testing.T) *traqruntime.Runtime {
	t.Helper()
	runtime, err := traqruntime.NewRuntime(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { runtime.Close() })
	return runtime
}

type compiler interface {
	Compile(context.Context, markdown.Grammar) (*markdown.CompiledGrammar, error)
}

func compileGrammar(t *testing.T, runtime compiler, recipe markdown.Grammar) *markdown.CompiledGrammar {
	t.Helper()
	grammar, err := runtime.Compile(t.Context(), recipe)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { grammar.Close() })
	return grammar
}

func withOutput[T any](t *testing.T, grammar *markdown.CompiledGrammar, output markdown.OutputSource[T]) *markdown.Parser[T] {
	t.Helper()
	parser, err := grammar.WithOutput(t.Context(), output)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { parser.Close() })
	return parser
}

func commonMarkGrammar(t *testing.T) markdown.Grammar {
	t.Helper()

	raw, err := os.ReadFile("../../../packages/profiles/commonmark/recipes/commonmark.json")
	if err != nil {
		t.Fatal(err)
	}

	var recipe markdown.GrammarConfiguration
	if err := json.Unmarshal(raw, &recipe); err != nil {
		t.Fatal(err)
	}

	selections := make([]markdown.Selection, len(recipe.Plugins))

	for i, entry := range recipe.Plugins {
		plugin := markdown.Plugin(entry.Plugin)
		selections[i] = plugin
		if variant := entry.Variant.Value; variant != nil {
			selections[i] = plugin.Variant(*variant)
		}
	}

	grammar, err := markdown.GrammarOf(recipe.Order, selections...)
	if err != nil {
		t.Fatal(err)
	}

	return grammar
}

func readWasm(t *testing.T) []byte {
	t.Helper()
	bytes, err := os.ReadFile("../../../packages/runtimes/traq/go/parser.wasm")

	if err != nil {
		t.Fatal(err)
	}

	return bytes
}
