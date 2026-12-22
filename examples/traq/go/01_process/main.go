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

type message struct {
	text       string
	extraction tfm.MessageExtraction
}

func newMessage(text string, extraction tfm.MessageExtraction) (message, error) {
	return message{text: text, extraction: extraction}, nil
}

func process(ctx context.Context, runtime *tfm.Runtime) error {
	const origin = "https://q.example.test"
	const source = "**Release notes**\n\n" + origin + "/files/00000000-0000-0000-0000-000000000001"

	grammar, err := runtime.Compile(ctx, tfm.V1())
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

	output := tfm.Combine(renderer, extractor, newMessage)
	parser, err := grammar.WithOutput(ctx, output)
	if err != nil {
		return err
	}

	result, err := parser.Parse(ctx, source)
	if err != nil {
		return err
	}

	fmt.Println("Attachments:", result.extraction.Attachments)
	fmt.Println("Plain text:", result.text)

	return nil
}
