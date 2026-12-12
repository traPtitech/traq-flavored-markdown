package integration

import (
	"bytes"
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
)

func TestFusedProcessing(t *testing.T) {
	ctx := context.Background()
	runtime, err := traqruntime.NewBundledRuntime(ctx, testPayloads)

	if err != nil {
		t.Fatal(err)
	}

	defer runtime.Close()
	origin := "https://q.example.test"
	source := "**hello**\n\n" + origin + "/files/00000000-0000-0000-0000-000000000001"
	parser, err := runtime.NewParser(ctx, traqRecipe)

	if err != nil {
		t.Fatal(err)
	}

	extractor, err := runtime.NewExtractor(ctx, traqruntime.ExtractorOptions{Origin: origin})

	if err != nil {
		t.Fatal(err)
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextOptions{Origin: origin})

	if err != nil {
		t.Fatal(err)
	}

	processor, err := runtime.NewProcessor(ctx, traqRecipe, traqruntime.ProcessorOptions{Origin: origin})

	if err != nil {
		t.Fatal(err)
	}

	for _, inline := range []bool{false, true} {
		parse, process := parser.Parse, processor.Process

		if inline {
			parse, process = parser.ParseInline, processor.ProcessInline
		}

		document, err := parse(ctx, source)

		if err != nil {
			t.Fatal(err)
		}

		extraction, err := extractor.Extract(ctx, document)

		if err != nil {
			t.Fatal(err)
		}

		text, err := renderer.Render(ctx, document)

		if err != nil {
			t.Fatal(err)
		}

		result, err := process(ctx, source)

		if err != nil {
			t.Fatal(err)
		}

		if !bytes.Equal(result.Document.JSON(), document.JSON()) || !reflect.DeepEqual(result.Extraction, extraction) || result.PlainText != text {
			t.Fatalf("fused result differs: %+v", result)
		}
	}

	preserved, err := runtime.NewProcessor(ctx, traqRecipe, traqruntime.ProcessorOptions{Whitespace: traqruntime.WhitespacePolicyPreserve})

	if err != nil {
		t.Fatal(err)
	}

	result, err := preserved.Process(ctx, "a\n\nb")

	if err != nil || !strings.Contains(result.PlainText, "\n") {
		t.Fatalf("whitespace policy: %+v, %v", result, err)
	}

	processor.Close()

	if _, err := processor.Process(ctx, source); err == nil {
		t.Fatal("disposed processor accepted a call")
	}
}
