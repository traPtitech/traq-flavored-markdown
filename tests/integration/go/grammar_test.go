package integration

import (
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"testing"

	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestGrammarDerivation(t *testing.T) {
	raw, err := os.ReadFile("../../fixtures/traq/grammar-builder.json")
	if err != nil {
		t.Fatal(err)
	}

	var fixture struct {
		Source   string                  `json:"source"`
		Children []any                   `json:"children"`
		Markers  []markdown.SyntaxMarker `json:"markers"`
	}

	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}

	ctx := t.Context()
	runtime, err := traqruntime.NewRuntime(ctx)
	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()

	draft := traqRecipe.WithoutPlugin(extensions.SyntaxMath)
	parser, err := runtime.NewParser(ctx, draft)
	if err != nil {
		t.Fatal(err)
	}

	defer parser.Close()

	parsed, err := parser.ParseInlineWithSyntax(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	var wire struct {
		Source   string `json:"source"`
		Children []any  `json:"children"`
	}

	if err := json.Unmarshal(documentJSON(t, parsed.Document()), &wire); err != nil {
		t.Fatal(err)
	}

	if wire.Source != fixture.Source || !reflect.DeepEqual(wire.Children, fixture.Children) {
		t.Fatalf("unexpected AST: %s", string(documentJSON(t, parsed.Document())))
	}

	node, _ := parsed.Document().NodeAt(1)
	facts, ok := parsed.SyntaxFor(node)
	if !ok || !reflect.DeepEqual(facts.Markers, fixture.Markers) {
		t.Fatalf("unexpected source facts: %#v", facts)
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	defer renderer.Close()

	var processed *markdown.Document
	var text string
	err = parser.ProcessInline(ctx, fixture.Source, markdown.AST(&processed), renderer.Output(&text))
	if err != nil {
		t.Fatal(err)
	}

	if string(documentJSON(t, processed)) != string(documentJSON(t, parsed.Document())) {
		t.Fatalf("collected AST used a different grammar: %s", string(documentJSON(t, processed)))
	}

	if foreign, ok := processed.NodeAt(node.ID()); !ok {
		t.Fatal("missing processed node")
	} else if _, ok := parsed.SyntaxFor(foreign); ok {
		t.Fatal("accepted node from another document")
	}

	_, err = runtime.NewParser(ctx, draft.WithoutPlugin(extensions.SyntaxMath))
	var failure *markdown.Error
	if !errors.As(err, &failure) || failure.Code != markdown.ErrorCodeInvalidRequest || failure.Path != "$.edits[1]" {
		t.Fatalf("expected the second edit to fail, got %v", err)
	}

	catalog := runtime.Capabilities().Catalog

	var common markdown.PluginSpec

	for _, plugin := range catalog.PluginExports {
		if plugin.Group+"/"+plugin.Member == commonmark.SyntaxCore {
			common = catalog.Plugins[plugin.ID]
			break
		}
	}

	rebuilt, err := runtime.NewParser(ctx, markdown.Grammar{}.WithPlugin(commonmark.SyntaxCore).WithRuleOrder(common.Rules))
	if err != nil {
		t.Fatal(err)
	}

	defer rebuilt.Close()

	document, err := rebuilt.ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	if string(documentJSON(t, document)) != string(documentJSON(t, parsed.Document())) {
		t.Fatalf("catalog rule order produced a different AST: %s", string(documentJSON(t, document)))
	}
}
