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
	withoutMath := standard.Without(extensions.SyntaxMath)

	minimal := tfm.Minimal()
	spoiler := traq.SyntaxSpoiler(traq.SpoilerOptions{Delimiter: traq.SpoilerBang})

	for _, variant := range []struct {
		label   string
		grammar tfm.Grammar
		source  string
	}{
		{"traQ v1", standard, "$x^2$"},
		{"traQ v1 without math", withoutMath, "$x^2$"},
		{"Core with math", minimal.With(extensions.SyntaxMath), "$x^2$"},
		{"Core with emphasis", minimal.With(commonmark.SyntaxEmphasis), "**hello**"},
		{"Core with spoilers", minimal.With(spoiler), "!!secret!!"},
	} {
		document, err := parseInline(ctx, runtime, variant.grammar, variant.source)
		if err != nil {
			return err
		}

		fmt.Printf("%s: %s\n", variant.label, document.Children()[0].Kind())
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
