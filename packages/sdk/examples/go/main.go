package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func main() {
	wasmPath := flag.String("wasm", "", "optional path to a matching Wasm artifact")
	flag.Parse()

	if err := run(*wasmPath); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(path string) (err error) {
	ctx := context.Background()
	var runtime *markdown.Runtime

	if path == "" {
		runtime, err = markdown.NewBundledRuntime(ctx)
	} else {
		var wasm []byte
		wasm, err = os.ReadFile(path)
		if err != nil {
			return err
		}

		runtime, err = markdown.NewRuntime(ctx, wasm)
	}

	if err != nil {
		return err
	}

	defer func() { err = errors.Join(err, runtime.Close()) }()

	parser, err := runtime.NewParser(ctx, markdown.GrammarTraqV1)
	if err != nil {
		return err
	}

	defer func() { err = errors.Join(err, parser.Close()) }()

	document, err := parser.Parse(ctx, "**hello** :stamp: $x$")
	if err != nil {
		return err
	}

	raw, err := json.Marshal(document)
	if err != nil {
		return err
	}

	fmt.Println(string(raw))

	extractor, err := runtime.NewExtractor(
		ctx,
		markdown.ExtractorOptions{Origin: "https://q.example.test"},
	)
	if err != nil {
		return err
	}

	defer func() { err = errors.Join(err, extractor.Close()) }()

	result, err := extractor.Extract(ctx, document)
	if err != nil {
		return err
	}

	raw, err = json.Marshal(result)
	if err != nil {
		return err
	}

	fmt.Println(string(raw))

	renderer, err := runtime.NewPlainTextRenderer(ctx, markdown.PlainTextOptions{Origin: "https://q.example.test"})
	if err != nil {
		return err
	}

	defer func() { err = errors.Join(err, renderer.Close()) }()

	text, err := renderer.Render(ctx, document)
	if err != nil {
		return err
	}

	fmt.Println(text)

	return nil
}
