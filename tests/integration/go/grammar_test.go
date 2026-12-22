package integration

import (
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"slices"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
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

	draft := traqGrammar.Without(extensions.SyntaxMath)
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

	restored := draft.Without(extensions.SyntaxMath).With(extensions.SyntaxMath)
	if !reflect.DeepEqual(restored.Configuration(), traqGrammar.Configuration()) {
		t.Fatal("restoring math changed the profile")
	}

	core, err := tfm.GrammarOf(commonmark.SyntaxCore)
	if err != nil {
		t.Fatal(err)
	}

	rebuilt, err := runtime.NewParser(ctx, core)
	if err != nil {
		t.Fatal(err)
	}

	defer rebuilt.Close()

	document, err := rebuilt.ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	if string(documentJSON(t, document)) != string(documentJSON(t, parsed.Document())) {
		t.Fatalf("core grammar produced a different AST: %s", string(documentJSON(t, document)))
	}
}

func TestGrammarOrderAndVariants(t *testing.T) {
	ctx := t.Context()
	runtime, err := tfm.NewRuntime(ctx)
	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()

	catalog := runtime.Capabilities().Catalog
	if !slices.Contains(catalog.Orders, "traq/v1") || !slices.Contains(catalog.Orders, "commonmark") {
		t.Fatalf("missing rule orders: %v", catalog.Orders)
	}

	spoiler := slices.IndexFunc(catalog.PluginExports, func(plugin markdown.PluginExport) bool {
		return plugin.Group+"/"+plugin.Member == string(traq.SyntaxSpoiler)
	})
	if spoiler < 0 || !slices.Contains(catalog.PluginExports[spoiler].Variants, "bang") {
		t.Fatal("missing spoiler variant")
	}

	grammar, err := tfm.GrammarOf(traq.SyntaxSpoilerBang, commonmark.SyntaxCore, traq.SyntaxSpoiler)
	if err != nil {
		t.Fatal(err)
	}

	v1 := tfm.V1()
	if grammar.Order() != v1.Order() || v1.Order() != "traq/v1" {
		t.Fatalf("unexpected default order %q", grammar.Order())
	}

	if !reflect.DeepEqual(v1.Configuration(), v1.With(traq.SyntaxSpoilerBang).Configuration()) {
		t.Fatal("traQ v1 must select the bang spoiler variant explicitly")
	}

	parser, err := runtime.NewParser(ctx, grammar)
	if err != nil {
		t.Fatal(err)
	}

	defer parser.Close()

	document, err := parser.ParseInline(ctx, "!!secret!!")
	if err != nil {
		t.Fatal(err)
	}

	if node, ok := document.NodeAt(0); !ok || node.Kind() != traq.SpoilerName {
		t.Fatalf("unexpected spoiler AST: %s", documentJSON(t, document))
	}

	unknownOrder, err := markdown.GrammarOf("unknown", commonmark.SyntaxCore)
	if err != nil {
		t.Fatal(err)
	}

	for _, test := range []struct {
		grammar tfm.Grammar
		path    string
	}{
		{unknownOrder, "$.order"},
		{grammar.With(traq.SyntaxSpoiler.Variant("unknown")), "$.plugins[1]"},
	} {
		_, err := runtime.NewParser(ctx, test.grammar)
		var failure *tfm.Error
		if !errors.As(err, &failure) || failure.Code != tfm.ErrorCodeInvalidRequest || failure.Path != test.path {
			t.Errorf("expected invalid selection at %s, got %v", test.path, err)
		}
	}
}
