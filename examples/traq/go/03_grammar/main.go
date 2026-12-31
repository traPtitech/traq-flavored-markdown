package main

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"traq-markdown-example/internal/example"

	"github.com/traPtitech/traq-flavored-markdown"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
)

func main() {
	example.Run(compareGrammars)
}

func compareGrammars(ctx context.Context, runtime *tfm.Runtime) error {
	catalog := runtime.Capabilities().Catalog
	plugins := make([]string, 0, len(catalog.PluginExports))

	for _, plugin := range catalog.PluginExports {
		plugins = append(plugins, plugin.Group+"/"+plugin.Member)
	}

	fmt.Println("Plugins provided by this Wasm:", strings.Join(plugins, ", "))

	standard := tfm.V1()
	minimal := tfm.Minimal()
	spoiler := traq.SyntaxSpoiler(traq.SpoilerOptions{Delimiter: traq.SpoilerBang})
	withMath := tfm.WithPlugin(extensions.SyntaxMath)

	for _, variant := range []struct {
		label   string
		base    tfm.Grammar
		source  string
		options []tfm.GrammarOption
	}{
		{"traQ v1", standard, "$x^2$", nil},
		{"traQ v1 without math", standard, "$x^2$", []tfm.GrammarOption{tfm.WithoutPlugin(extensions.SyntaxMath)}},
		{"Core with math", minimal, "$x^2$", []tfm.GrammarOption{withMath}},
		{"Core with emphasis", minimal, "**hello**", []tfm.GrammarOption{tfm.WithPlugin(commonmark.SyntaxEmphasis)}},
		{"Core with spoilers", minimal, "!!secret!!", []tfm.GrammarOption{tfm.WithPlugin(spoiler)}},
		{"CommonMark with math", tfm.CommonMark(), "$x^2$", []tfm.GrammarOption{tfm.WithOrder(standard.Order()), withMath}},
	} {
		grammar, err := variant.base.Derive(variant.options...)
		if err != nil {
			return err
		}

		document, err := parseInline(ctx, runtime, grammar, variant.source)
		if err != nil {
			return err
		}

		root, ok := document.FirstChild()
		if !ok {
			return fmt.Errorf("expected a node for %s", variant.label)
		}

		fmt.Printf("%s: %s\n", variant.label, root.Kind())
	}

	return nil
}

func parseInline(ctx context.Context, runtime *tfm.Runtime, recipe tfm.Grammar, source string) (document tfm.Document, err error) {
	grammar, err := runtime.Compile(ctx, recipe)
	if err != nil {
		return nil, err
	}

	defer func() { err = errors.Join(err, grammar.Close()) }()

	parser, err := grammar.WithOutput(ctx, tfm.AST())
	if err != nil {
		return nil, err
	}

	return parser.ParseInline(ctx, source)
}
