package main

import (
	"context"
	"fmt"
	"strings"

	"traq-markdown-example/internal/example"

	"github.com/traPtitech/traq-flavored-markdown"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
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
	withoutMath := standard.WithoutPlugin(extensions.SyntaxMath)

	commonmarkWithMath := tfm.Grammar{}.
		WithPlugin(commonmark.SyntaxCore).
		WithPlugin(extensions.SyntaxMath)

	for _, variant := range []struct {
		label   string
		grammar tfm.Grammar
	}{
		{"traQ v1", standard},
		{"traQ v1 without math", withoutMath},
		{"CommonMark with math", commonmarkWithMath},
	} {
		parser, err := runtime.NewParser(ctx, variant.grammar)
		if err != nil {
			return err
		}

		document, err := parser.ParseInline(ctx, "$x^2$")
		if err != nil {
			return err
		}

		fmt.Printf("%s: %s\n", variant.label, document.Children()[0].Kind())
	}

	return nil
}
