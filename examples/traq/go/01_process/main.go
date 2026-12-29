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
	const aliceID = "00000000-0000-0000-0000-000000000003"
	const groupID = "00000000-0000-0000-0000-000000000002"
	const team = `!{"type":"group","raw":"@team","id":"` + groupID + `"}`
	const source = "**Release notes** " + team + "\n\n" + origin + "/files/00000000-0000-0000-0000-000000000001"

	grammar, err := runtime.Compile(ctx, tfm.V1())
	if err != nil {
		return err
	}

	text := tfm.PlainText(tfm.PlainTextRendererOptions{Origin: origin})
	extraction := tfm.ExtractMessage(tfm.MessageExtractorOptions{Origin: origin})
	output := tfm.Combine(text, extraction, newMessage)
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
	fmt.Println("Mentions Alice:", tfm.MentionsUser(result.extraction.References, aliceID, []string{groupID}))

	reader, err := grammar.WithOutput(ctx, tfm.AST())
	if err != nil {
		return err
	}

	document, err := reader.ParseInline(ctx, "**Draft title**")
	if err != nil {
		return err
	}

	processor, err := runtime.Prepare(ctx, output)
	if err != nil {
		return err
	}

	title, err := processor.Process(ctx, document)
	if err != nil {
		return err
	}

	fmt.Println("From an existing document:", title.text)
	return nil
}
