package integration

import (
	"errors"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestValidatedSnapshotsAcrossConsumers(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	parser := withOutput(t, grammar, markdown.AST())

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

		if !errors.As(err, &typed) || typed.Code != "resource_limit" || typed.Resource != "origin_bytes" ||
			typed.Limit == nil || *typed.Limit != 2048 || typed.Actual == nil || *typed.Actual != 2049 {
			t.Fatal(err)
		}
	}
}
