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

func deriveGrammar(t *testing.T, grammar tfm.Grammar, options ...tfm.GrammarOption) tfm.Grammar {
	t.Helper()
	next, err := grammar.Derive(options...)
	if err != nil {
		t.Fatal(err)
	}

	return next
}

func TestBundledGrammars(t *testing.T) {
	minimal := tfm.Minimal().Configuration()
	core := []markdown.PluginSelection{{Plugin: string(commonmark.SyntaxCore)}}
	if minimal.Order != "traq/v1" || !slices.Equal(minimal.Plugins, core) {
		t.Fatalf("unexpected minimal grammar: %+v", minimal)
	}

	catalog := newRuntime(t).Capabilities().Catalog
	var features []markdown.Selection

	for _, export := range catalog.PluginExports {
		if export.Group == "commonmark" {
			features = append(features, markdown.Plugin(export.Group+"/"+export.Member))
		}
	}

	all, err := markdown.GrammarOf("commonmark", features...)
	if err != nil {
		t.Fatal(err)
	}

	if got := tfm.CommonMark().Configuration(); !reflect.DeepEqual(got, all.Configuration()) {
		t.Fatalf("expected the full CommonMark grammar, got %+v", got)
	}
}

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
	runtime := newRuntime(t)
	v1 := tfm.V1()
	original := v1.Configuration()
	draft := deriveGrammar(t, v1, tfm.WithoutPlugin(extensions.SyntaxMath))
	if !reflect.DeepEqual(v1.Configuration(), original) {
		t.Fatal("removing math mutated traQ v1")
	}

	grammar := compileGrammar(t, runtime, draft)
	parser := withOutput(t, grammar, markdown.AST().WithSyntax())

	parsed, err := parser.ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	var wire struct {
		Source   string `json:"source"`
		Children []any  `json:"children"`
	}

	if err := json.Unmarshal(documentJSON(t, parsed), &wire); err != nil {
		t.Fatal(err)
	}

	if wire.Source != fixture.Source || !reflect.DeepEqual(wire.Children, fixture.Children) {
		t.Fatalf("unexpected AST: %s", documentJSON(t, parsed))
	}

	node, _ := parsed.NodeAt(1)
	facts, ok := parsed.SyntaxFor(node)
	if !ok || !reflect.DeepEqual(facts.Markers, fixture.Markers) {
		t.Fatalf("unexpected source facts: %#v", facts)
	}

	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})

	type rendered struct {
		document markdown.Document
		text     string
	}

	output := markdown.Combine(markdown.AST(), textOutput, func(document markdown.Document, text string) (rendered, error) {
		return rendered{document, text}, nil
	})

	processed, err := withOutput(t, grammar, output).ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	if string(documentJSON(t, processed.document)) != string(documentJSON(t, parsed)) {
		t.Fatalf("collected AST used a different grammar: %s", documentJSON(t, processed.document))
	}

	if text, err := prepare(t, runtime, textOutput).Process(ctx, parsed); err != nil || text != processed.text {
		t.Fatalf("derived grammar rendered %q, want %q: %v", processed.text, text, err)
	}

	if foreign, ok := processed.document.NodeAt(node.ID()); !ok {
		t.Fatal("missing processed node")
	} else if _, ok := parsed.SyntaxFor(foreign); ok {
		t.Fatal("accepted node from another document")
	}

	restored := deriveGrammar(t, draft, tfm.WithPlugin(extensions.SyntaxMath))
	if !reflect.DeepEqual(restored.Configuration(), original) {
		t.Fatal("restoring math changed the profile")
	}

	minimal := tfm.Minimal()
	plain := withOutput(t, compileGrammar(t, runtime, minimal), markdown.AST())
	text, err := plain.ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	if children := text.Children(); len(children) != 1 || children[0].Kind() != commonmark.TextName {
		t.Fatalf("core interpreted emphasis: %s", documentJSON(t, text))
	}

	emphasis := deriveGrammar(t, minimal, tfm.WithPlugin(commonmark.SyntaxEmphasis))
	rebuilt := withOutput(t, compileGrammar(t, runtime, emphasis), markdown.AST())
	document, err := rebuilt.ParseInline(ctx, fixture.Source)
	if err != nil {
		t.Fatal(err)
	}

	if string(documentJSON(t, document)) != string(documentJSON(t, parsed)) {
		t.Fatalf("core with emphasis produced a different AST: %s", documentJSON(t, document))
	}
}

func TestGrammarOrderAndVariants(t *testing.T) {
	ctx := t.Context()
	runtime, err := tfm.NewRuntime(ctx)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { runtime.Close() })

	catalog := runtime.Capabilities().Catalog
	if !slices.Contains(catalog.Orders, "traq/v1") || !slices.Contains(catalog.Orders, "commonmark") {
		t.Fatalf("missing rule orders: %v", catalog.Orders)
	}

	const spoiler markdown.Plugin = "traq/spoiler"
	index := slices.IndexFunc(catalog.PluginExports, func(plugin markdown.PluginExport) bool {
		return plugin.Group+"/"+plugin.Member == string(spoiler)
	})
	if index < 0 || !slices.Contains(catalog.PluginExports[index].Variants, "bang") {
		t.Fatal("missing spoiler variant")
	}

	defaultSpoiler := traq.SyntaxSpoiler(traq.SpoilerOptions{})
	bang := traq.SyntaxSpoiler(traq.SpoilerOptions{Delimiter: traq.SpoilerBang})

	if plugin, _, explicit := defaultSpoiler.Syntax(); plugin != spoiler || explicit {
		t.Fatal("empty spoiler options must leave the delimiter unspecified")
	}

	if plugin, variant, explicit := bang.Syntax(); plugin != spoiler || !explicit || variant != "bang" {
		t.Fatal("explicit spoiler delimiter must select the bang variant")
	}

	grammar, err := tfm.GrammarOf(bang, commonmark.SyntaxCore, defaultSpoiler)
	if err != nil {
		t.Fatal(err)
	}

	v1 := tfm.V1()
	if grammar.Order() != v1.Order() || v1.Order() != "traq/v1" {
		t.Fatalf("unexpected default order %q", grammar.Order())
	}

	withBang := tfm.WithPlugin(bang)
	if !reflect.DeepEqual(grammar.Configuration(), deriveGrammar(t, tfm.Minimal(), withBang).Configuration()) {
		t.Fatal("an unspecified delimiter replaced the explicit selection")
	}

	if !reflect.DeepEqual(v1.Configuration(), deriveGrammar(t, v1, withBang).Configuration()) {
		t.Fatal("traQ v1 must select the bang spoiler variant explicitly")
	}

	compiled := compileGrammar(t, runtime, grammar)
	parser := withOutput(t, compiled, tfm.AST())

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
		{deriveGrammar(t, grammar, tfm.WithPlugin(spoiler.Variant("unknown"))), "$.plugins[1]"},
	} {
		_, err := runtime.Compile(ctx, test.grammar)
		var failure, cause *tfm.Error
		if !errors.As(err, &failure) || failure.Code != tfm.ErrorCodeInvalidGrammar || failure.Path != test.path ||
			failure.Operation != "compile" || !errors.As(failure.Cause, &cause) || cause.Operation != "configureGrammar" {
			t.Errorf("expected invalid selection at %s, got %v", test.path, err)
		}
	}
}
