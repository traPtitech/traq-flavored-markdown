package integration

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestCombinedOutputsShareOneSyntaxDocument(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	extractor, err := runtime.NewMessageExtractor(ctx, traqruntime.MessageExtractorOptions{})
	if err != nil {
		t.Fatal(err)
	}

	type message struct {
		document   markdown.SyntaxDocument
		text       string
		extraction traqruntime.MessageExtraction
	}

	ast := markdown.AST()
	shared := markdown.Combine(ast, ast.WithSyntax(), func(doc markdown.Document, syntax markdown.SyntaxDocument) (markdown.SyntaxDocument, error) {
		if doc == nil || doc != syntax {
			return nil, errors.New("AST and syntax outputs did not share a document")
		}

		return syntax, nil
	})

	native := markdown.Combine(renderer, extractor, func(text string, extraction traqruntime.MessageExtraction) (message, error) {
		return message{text: text, extraction: extraction}, nil
	})

	output := markdown.Combine(shared, native, func(doc markdown.SyntaxDocument, result message) (message, error) {
		result.document = doc
		return result, nil
	})

	parser := withOutput(t, grammar, output)

	for _, parse := range []func(context.Context, string) (message, error){parser.Parse, parser.ParseInline} {
		result, err := parse(ctx, "**hello** world")
		if err != nil {
			t.Fatal(err)
		}

		document := result.document
		found := false

		for node := range document.Nodes() {
			if node.Kind() == commonmark.StrongName {
				_, found = document.SyntaxFor(node)
				break
			}
		}

		if !found {
			t.Fatal("missing strong node or its syntax")
		}

		want, err := renderer.Render(ctx, document)
		if err != nil || result.text != want {
			t.Fatalf("render %q, want %q, %v", result.text, want, err)
		}

		expected, err := extractor.Extract(ctx, document)
		if err != nil || !reflect.DeepEqual(expected, result.extraction) {
			t.Fatalf("extraction %+v, want %+v, %v", result.extraction, expected, err)
		}
	}
}

func TestReusedOutputEvaluatesOncePerParse(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	calls := 0
	text := renderer.Map(func(value string) (string, error) {
		calls++
		return value, nil
	})

	upper := text.Map(func(value string) (string, error) {
		return strings.ToUpper(value), nil
	})

	join := func(a, b string) (string, error) { return a + "/" + b, nil }
	both := markdown.Combine(text, upper, join)
	parser := withOutput(t, grammar, markdown.Combine(both, text, join))

	for i, source := range []string{"one", "two"} {
		got, err := parser.Parse(ctx, "**"+source+"**")
		want := source + "/" + strings.ToUpper(source) + "/" + source
		if err != nil || got != want || calls != i+1 {
			t.Fatalf("result %q, want %q, calls %d: %v", got, want, calls, err)
		}
	}
}

func TestFailedOutputReturnsZeroAndPreservesTheError(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	type result struct {
		text  string
		nodes int
	}

	mapError := errors.New("map failed")
	combineError := errors.New("combine failed")
	count := markdown.AST().Map(func(document markdown.Document) (int, error) {
		if document.Source() == "map" {
			return 99, mapError
		}

		return document.NodeCount(), nil
	})

	combinations := 0
	output := markdown.Combine(renderer, count, func(text string, nodes int) (result, error) {
		combinations++
		value := result{text, nodes}
		if text == "combine" {
			return value, combineError
		}

		return value, nil
	})

	completed := 0
	parser := withOutput(t, grammar, output.Map(func(value result) (result, error) {
		completed++
		return value, nil
	}))

	if got, err := parser.Parse(ctx, "map"); err != mapError || got != (result{}) || combinations != 0 {
		t.Fatalf("map failure: %+v %v, combinations %d", got, err, combinations)
	}

	if got, err := parser.Parse(ctx, "combine"); err != combineError || got != (result{}) || combinations != 1 {
		t.Fatalf("combine failure: %+v %v, combinations %d", got, err, combinations)
	}

	canceled, cancel := context.WithCancel(ctx)
	cancel()
	got, err := parser.Parse(canceled, "canceled")
	var detail *markdown.Error
	if !errors.Is(err, context.Canceled) || !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeCanceled || got != (result{}) {
		t.Fatalf("canceled: %+v %v", got, err)
	}

	if completed != 0 {
		t.Fatal("ran a downstream transform after a failure")
	}

	got, err = parser.ParseInline(ctx, "retry")
	if err != nil || got != (result{"retry", 1}) || completed != 1 {
		t.Fatalf("retry: %+v %v, completed %d", got, err, completed)
	}
}

func TestPreparedOutputsKeepTheirRenderingOptions(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())

	var empty markdown.Output[string]
	if _, err := grammar.WithOutput(ctx, empty); err == nil {
		t.Fatal("accepted an empty output")
	}

	var missing *traqruntime.PlainTextRenderer
	if _, err := grammar.WithOutput(ctx, missing); err == nil {
		t.Fatal("accepted a nil renderer")
	}

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	preserved, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{Whitespace: traqruntime.WhitespacePolicyPreserve})
	if err != nil {
		t.Fatal(err)
	}

	output := markdown.Combine(renderer, preserved, func(collapsed, expanded string) ([2]string, error) {
		return [2]string{collapsed, expanded}, nil
	})

	parser := withOutput(t, grammar, output)

	const source = "a\n\nb"
	want, err := parser.Parse(ctx, source)
	if err != nil || want[0] != "a b" || !strings.Contains(want[1], "\n") {
		t.Fatalf("different rendering settings: %q %v", want, err)
	}

	if err := renderer.Close(); err != nil {
		t.Fatal(err)
	}

	if got, err := parser.Parse(ctx, source); err != nil || got != want {
		t.Fatalf("prepared result changed after renderer.Close: %q %v", got, err)
	}

	if _, err := grammar.WithOutput(ctx, output); err == nil {
		t.Fatal("prepared a new parser with a closed renderer")
	}
}

func TestNativeProcessingRequiresSameRuntime(t *testing.T) {
	ctx := t.Context()
	first, second := newRuntime(t), newRuntime(t)
	grammar := compileGrammar(t, first, traqprofile.V1())

	renderer, err := second.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := grammar.WithOutput(ctx, renderer); err == nil {
		t.Fatal("accepted foreign session")
	}

	parser := withOutput(t, grammar, markdown.AST())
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
