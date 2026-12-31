package main

import (
	"context"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown"
	"traq-markdown-example/internal/example"
)

func main() {
	example.Run(inspectSyntax)
}

func inspectSyntax(ctx context.Context, runtime *tfm.Runtime) error {
	grammar, err := runtime.Compile(ctx, tfm.V1())
	if err != nil {
		return err
	}

	parser, err := grammar.WithOutput(ctx, tfm.AST().WithSyntax())
	if err != nil {
		return err
	}

	document, err := parser.ParseInline(ctx, "**こんにちは**")
	if err != nil {
		return err
	}

	strong, ok := document.FirstChild()
	if !ok {
		return fmt.Errorf("expected strong emphasis")
	}

	facts, ok := document.SyntaxFor(strong)
	if !ok {
		return fmt.Errorf("missing syntax for strong node")
	}

	source := document.Source()

	for _, span := range facts.Content {
		fmt.Printf("Content: %q\n", source[span.Start:span.End])
	}

	for _, marker := range facts.Markers {
		for _, span := range marker.Spans() {
			fmt.Printf("%s: %q\n", marker.Kind(), source[span.Start:span.End])
		}
	}

	return nil
}
