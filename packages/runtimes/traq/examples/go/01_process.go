//go:build ignore

package main

import (
	"context"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"traq-markdown-example/internal/example"
)

func main() {
	example.Run(process)
}

func process(ctx context.Context, runtime *traqruntime.Runtime) error {
	const origin = "https://q.example.test"
	const source = "**Release notes**\n\n" + origin + "/files/00000000-0000-0000-0000-000000000001"
	processor, err := runtime.NewProcessor(ctx, runtime.GrammarFromRecipe(traqprofile.V1()), traqruntime.ProcessorOptions{Origin: origin})
	if err != nil {
		return err
	}

	result, err := processor.Process(ctx, source)
	if err != nil {
		return err
	}

	fmt.Println("Attachments:", result.Extraction.Attachments)
	fmt.Println("Plain text:", result.PlainText)

	return nil
}
