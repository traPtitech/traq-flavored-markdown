package integration

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func newRuntime(t *testing.T) *traqruntime.Runtime {
	t.Helper()
	runtime, err := traqruntime.NewRuntime(t.Context())
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { runtime.Close() })
	return runtime
}

func TestProcessSharesDocument(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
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

	for _, process := range []func(context.Context, string, ...markdown.Output) error{parser.Process, parser.ProcessInline} {
		var text string
		var extracted traqruntime.MessageExtraction
		var document, host *markdown.Document
		err := process(ctx, "hello **world**", markdown.AST(&document), renderer.Output(&text), extractor.Output(&extracted), markdown.Project(&host, func(document *markdown.Document) (*markdown.Document, error) {
			if _, err := parser.Parse(ctx, "reentrant"); err != nil {
				return nil, err
			}

			return document, nil
		}))
		if err != nil {
			t.Fatal(err)
		}

		if document == nil || host != document {
			t.Fatal("host projections did not share an AST")
		}

		want, err := renderer.Render(ctx, document)
		if err != nil || text != want {
			t.Fatalf("render %q, want %q, %v", text, want, err)
		}

		expected, err := extractor.Extract(ctx, document)
		if err != nil || !reflect.DeepEqual(expected, extracted) {
			t.Fatalf("extraction %+v, want %+v, %v", extracted, expected, err)
		}
	}
}

func TestProcessCommitsOnlyAfterSuccess(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	parser, err := runtime.NewParser(ctx, traqGrammar)
	if err != nil {
		t.Fatal(err)
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	preserved, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{Whitespace: traqruntime.WhitespacePolicyPreserve})
	if err != nil {
		t.Fatal(err)
	}

	text := "unchanged"
	count := 99
	var document *markdown.Document
	failed := errors.New("host projection failed")
	err = parser.Process(ctx, "a", renderer.Output(&text), markdown.AST(&document), markdown.Project(&count, func(*markdown.Document) (int, error) { return 1, failed }))
	if !errors.Is(err, failed) || text != "unchanged" || document != nil || count != 99 {
		t.Fatalf("partial update: %q %v %d %v", text, document, count, err)
	}

	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if err := parser.Process(canceled, "a", renderer.Output(&text)); !errors.Is(err, context.Canceled) || text != "unchanged" {
		t.Fatalf("canceled: %q %v", text, err)
	}

	if err := parser.Process(ctx, "a", renderer.Output(nil)); err == nil {
		t.Fatal("accepted nil destination")
	}

	var expanded string
	if err := parser.Process(ctx, "a\n\nb", renderer.Output(&text), preserved.Output(&expanded)); err != nil || expanded == text {
		t.Fatalf("different rendering settings: %q, %q, %v", expanded, text, err)
	}

	pending := renderer.Output(&text)
	if err := renderer.Close(); err != nil {
		t.Fatal(err)
	}

	if err := parser.Process(ctx, "a", pending); err == nil {
		t.Fatal("closed renderer accepted")
	}
}

func TestNativeProcessingRequiresSameRuntime(t *testing.T) {
	ctx := t.Context()
	first, second := newRuntime(t), newRuntime(t)
	parser, err := first.NewParser(ctx, traqGrammar)
	if err != nil {
		t.Fatal(err)
	}

	renderer, err := second.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	var text string
	if err := parser.Process(ctx, "x", renderer.Output(&text)); err == nil {
		t.Fatal("accepted foreign session")
	}

	doc, err := parser.Parse(ctx, "x")
	if err != nil {
		t.Fatal(err)
	}

	if err := first.Close(); err != nil {
		t.Fatal(err)
	}

	if text, err := renderer.Render(ctx, doc); err != nil || text != "x" {
		t.Fatalf("cross-runtime result %q %v", text, err)
	}
}
