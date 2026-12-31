package integration

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
)

type treeFixture struct {
	Example  int
	Name     string
	Source   string
	Expected map[string]struct {
		OK map[string]any `json:"Ok"`
	}
}

func readCases[T any](t *testing.T, file string, count int) []T {
	t.Helper()
	raw, err := os.ReadFile("../../fixtures/" + file + ".json")
	if err != nil {
		t.Fatal(err)
	}

	var cases []T
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatalf("%s: %v", file, err)
	}

	if len(cases) != count {
		t.Fatalf("%s: got %d cases, want %d", file, len(cases), count)
	}

	return cases
}

func TestFixtureAST(t *testing.T) {
	parser := parserFor(t, traqprofile.V1())
	inputs := readCases[struct {
		Example  int
		Markdown string
	}](t, "commonmark-0.31.2", 652)
	trees := readCases[treeFixture](t, "traq/traq-v1-commonmark", len(inputs))
	extensions := readCases[treeFixture](t, "traq/traq-v1-extensions", 21)

	check := func(name, source string, fixture treeFixture) {
		t.Helper()

		for _, mode := range []string{"block", "inline"} {
			parse := parser.Parse
			if mode == "inline" {
				parse = parser.ParseInline
			}

			expected := fixture.Expected[mode].OK
			if expected == nil || expected["source"] != source {
				t.Fatalf("%s %s: missing tree or mismatched source", name, mode)
			}

			document, err := parse(t.Context(), source)
			if err != nil {
				t.Fatalf("%s %s: %v", name, mode, err)
			}

			raw := documentJSON(t, document)
			var actual map[string]any
			if err := json.Unmarshal(raw, &actual); err != nil {
				t.Fatalf("%s %s: %v", name, mode, err)
			}

			if !reflect.DeepEqual(actual, expected) {
				t.Fatalf("%s %s: AST mismatch\ngot %s\nwant %v", name, mode, raw, expected)
			}
		}
	}

	for index, input := range inputs {
		tree := trees[index]
		if input.Example != index+1 || tree.Example != input.Example {
			t.Fatalf("CommonMark case %d: input %d, tree %d", index+1, input.Example, tree.Example)
		}

		check(fmt.Sprintf("CommonMark %d", input.Example), input.Markdown, tree)
	}

	for _, fixture := range extensions {
		check(fixture.Name, fixture.Source, fixture)
	}
}
