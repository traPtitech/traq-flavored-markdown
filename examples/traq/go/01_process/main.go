package main

import (
	"context"
	"fmt"

	"traq-markdown-example/internal/example"

	"github.com/traPtitech/traq-flavored-markdown"
)

func main() {
	example.Run(process)
}

func process(ctx context.Context, runtime *tfm.Runtime) error {
	const origin = "https://q.example.test"
	const source = "**Release notes**\n\n" + origin + "/files/00000000-0000-0000-0000-000000000001"
	parser, err := runtime.NewParser(ctx, tfm.V1())
	if err != nil {
		return err
	}

	extractor, err := runtime.NewMessageExtractor(ctx, tfm.MessageExtractorOptions{Origin: origin})
	if err != nil {
		return err
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, tfm.PlainTextRendererOptions{Origin: origin})
	if err != nil {
		return err
	}

	var extraction tfm.MessageExtraction
	var plainText string
	if err := parser.Process(ctx, source, extractor.Output(&extraction), renderer.Output(&plainText)); err != nil {
		return err
	}

	fmt.Println("Attachments:", extraction.Attachments)
	fmt.Println("Plain text:", plainText)

	return nil
}
