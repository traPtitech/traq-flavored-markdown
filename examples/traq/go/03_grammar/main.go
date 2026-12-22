package main

import (
	"context"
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

	commonmarkWithMath, err := tfm.GrammarOf(commonmark.SyntaxCore, extensions.SyntaxMath)
	if err != nil {
		return err
	}

	for _, variant := range []struct {
		label   string
		grammar tfm.Grammar
		source  string
	}{
		{"traQ v1", standard, "$x^2$"},
		{"traQ v1 without math", withoutMath, "$x^2$"},
		{"CommonMark with math", commonmarkWithMath, "$x^2$"},
		{"With spoilers", commonmarkWithMath.With(traq.SyntaxSpoilerBang), "!!secret!!"},
	} {
		parser, err := runtime.NewParser(ctx, variant.grammar)
		if err != nil {
			return err
		}

		document, err := parser.ParseInline(ctx, variant.source)
		parser.Close()
		if err != nil {
			return err
		}

		fmt.Printf("%s: %s\n", variant.label, document.Children()[0].Kind())
	}

	return nil
}
