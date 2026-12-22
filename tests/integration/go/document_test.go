package integration

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestValidatedSnapshotsAcrossConsumers(t *testing.T) {
	ctx := context.Background()
	runtime, err := traqruntime.NewRuntime(ctx)

	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()
	parser, err := runtime.NewParser(ctx, traqGrammar)

	if err != nil {
		t.Fatal(err)
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})

	if err != nil {
		t.Fatal(err)
	}

	extractor, err := runtime.NewMessageExtractor(ctx, traqruntime.MessageExtractorOptions{})

	if err != nil {
		t.Fatal(err)
	}

	validated, err := parser.Parse(ctx, "**é😀**")

	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		text, err := renderer.Render(ctx, validated)

		if err != nil || text != "é😀" {
			t.Fatalf("%q %v", text, err)
		}

		result, err := extractor.Extract(ctx, validated)

		if err != nil || result.MessageMarkdown != "**é😀**" {
			t.Fatalf("%+v %v", result, err)
		}
	}

	snapshot, err := parser.Parse(ctx, "original")

	if err != nil {
		t.Fatal(err)
	}

	clear(snapshot.Children())

	if text, err := renderer.Render(ctx, snapshot); err != nil || text != "original" {
		t.Fatalf("snapshot: %q %v", text, err)
	}

	if _, err := parser.Parse(ctx, string([]byte{0xff})); err == nil {
		t.Fatal("accepted invalid UTF-8")
	} else {
		var typed *markdown.Error

		if !errors.As(err, &typed) || typed.Code != "invalid_utf8" {
			t.Fatal(err)
		}
	}

	if _, err := parser.Parse(ctx, "reusable"); err != nil {
		t.Fatal(err)
	}

	if _, err := runtime.NewMessageExtractor(ctx, traqruntime.MessageExtractorOptions{Origin: strings.Repeat("x", 2049)}); err == nil {
		t.Fatal("accepted resource excess")
	} else {
		var typed *markdown.Error

		if !errors.As(err, &typed) || typed.Code != "resource_limit" || typed.Resource != "origin_bytes" {
			t.Fatal(err)
		}
	}
}
