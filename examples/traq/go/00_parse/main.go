package main

import (
	"context"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown"
	extensions "github.com/traPtitech/traq-flavored-markdown/packages/plugins/extensions/go"
	"traq-markdown-example/internal/example"
)

func main() {
	example.Run(parse)
}

func parse(ctx context.Context, runtime *tfm.Runtime) error {
	grammar, err := runtime.Compile(ctx, tfm.V1())
	if err != nil {
		return err
	}

	parser, err := grammar.WithOutput(ctx, tfm.AST())
	if err != nil {
		return err
	}

	document, err := parser.Parse(ctx, "# Hello\n\n:wave:")
	if err != nil {
		return err
	}

	for _, block := range document.Children() {
		span := block.Span()
		fmt.Printf("%s: %s\n", block.Kind(), document.Source()[span.Start:span.End])
	}

	inline, err := parser.ParseInline(ctx, "$x^2$")
	if err != nil {
		return err
	}

	for _, node := range inline.Children() {
		math, err := node.PayloadAs[extensions.InlineMath]()
		if err != nil {
			return err
		}

		if math != nil {
			fmt.Printf("Inline math TeX: %s\n", math.Tex)
		}
	}

	return nil
}
