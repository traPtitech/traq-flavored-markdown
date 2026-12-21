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
	parser, err := runtime.NewParser(ctx, tfm.V1())
	if err != nil {
		return err
	}

	parsed, err := parser.ParseInlineWithSyntax(ctx, "**こんにちは**")
	if err != nil {
		return err
	}

	document := parsed.Document()
	facts, ok := parsed.SyntaxFor(document.Children()[0])
	if !ok {
		return fmt.Errorf("missing syntax for strong node")
	}

	source := document.Source()

	for _, span := range facts.Content {
		fmt.Printf("Content: %q\n", source[span.Start:span.End])
	}

	for _, marker := range facts.Markers {
		for _, span := range marker.Spans {
			fmt.Printf("%s: %q\n", marker.Kind, source[span.Start:span.End])
		}
	}

	return nil
}
