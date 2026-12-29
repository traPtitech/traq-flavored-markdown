package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestPlainTextOptionsMatchSharedFixtures(t *testing.T) {
	raw, err := os.ReadFile("../../fixtures/traq/plain-text-options.json")
	if err != nil {
		t.Fatal(err)
	}

	var cases []struct {
		Source   string
		Options  tfm.PlainTextRendererOptions
		Expected string
	}

	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()

	if err := decoder.Decode(&cases); err != nil {
		t.Fatal(err)
	}

	if len(cases) == 0 {
		t.Fatal("missing plain text cases")
	}

	grammar := compileGrammar(t, newRuntime(t), tfm.V1())

	for _, fixture := range cases {
		parser := withOutput(t, grammar, tfm.PlainText(fixture.Options))
		actual, err := parser.Parse(t.Context(), fixture.Source)
		if err != nil {
			t.Fatal(err)
		}

		if actual != fixture.Expected {
			t.Errorf("source %q: got %q, want %q", fixture.Source, actual, fixture.Expected)
		}
	}
}

func TestIndependentOutputsKeepOptionsAcrossRuntimes(t *testing.T) {
	ctx := t.Context()
	const origin = "https://q.example.test"
	const id = "00000000-0000-0000-0000-000000000001"
	const source = "a\n\nb\n\n<" + origin + "/files/" + id + ">"

	type result struct {
		text        string
		attachments []string
	}

	render := tfm.PlainTextRendererOptions{Origin: origin, Whitespace: tfm.WhitespacePolicyPreserve}
	extract := tfm.MessageExtractorOptions{Origin: origin}
	output := tfm.Combine(tfm.PlainText(render), tfm.ExtractMessage(extract), func(text string, message tfm.MessageExtraction) (result, error) {
		return result{text, message.Attachments}, nil
	})

	render.Whitespace = tfm.WhitespacePolicyCollapse
	extract.Origin = ""

	first := newRuntime(t)
	grammar := compileGrammar(t, first, tfm.V1())
	parsed, err := withOutput(t, grammar, output).Parse(ctx, source)
	if err != nil || !strings.Contains(parsed.text, "\n") || !reflect.DeepEqual(parsed.attachments, []string{id}) {
		t.Fatalf("prepared parser changed the original options: %+v, %v", parsed, err)
	}

	document, err := withOutput(t, grammar, tfm.AST()).Parse(ctx, source)
	if err != nil {
		t.Fatal(err)
	}

	if err := first.Close(); err != nil {
		t.Fatal(err)
	}

	processed, err := prepare(t, newRuntime(t), output).Process(ctx, document)
	if err != nil || !reflect.DeepEqual(processed, parsed) {
		t.Fatalf("processor on a second runtime: %+v, want %+v, %v", processed, parsed, err)
	}
}

func TestPlainTextCapturesOptionalSettings(t *testing.T) {
	const origin = "https://q.example.test"
	const source = "!!secret!!\n" + origin + "/files/00000000-0000-0000-0000-000000000001"
	options := tfm.PlainTextRendererOptions{
		Origin:          origin,
		AttachmentLabel: new("[file]"),
		LineBreaks:      new(tfm.WhitespacePolicyPreserve),
		Spoilers:        tfm.SpoilerPolicyReveal,
	}

	output := tfm.PlainText(options)
	*options.AttachmentLabel = "changed"
	*options.LineBreaks = tfm.WhitespacePolicyCollapse

	grammar := compileGrammar(t, newRuntime(t), tfm.V1())
	text, err := withOutput(t, grammar, output).Parse(t.Context(), source)
	if err != nil || text != "secret\n[file]\n" {
		t.Fatalf("unexpected plain text %q: %v", text, err)
	}
}

func TestIndependentOutputsValidateBeforeEncoding(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, tfm.V1())

	for _, options := range []tfm.PlainTextRendererOptions{
		{AttachmentLabel: new("\xff")},
		{CitationLabel: new("\xff")},
	} {
		_, err := grammar.WithOutput(ctx, tfm.PlainText(options))
		var detail *tfm.Error
		if !errors.As(err, &detail) || detail.Code != tfm.ErrorCodeInvalidUTF8 {
			t.Fatalf("expected invalid UTF-8 for label, got %v", err)
		}
	}

	for _, check := range []struct {
		origin string
		code   tfm.ErrorCode
	}{
		{"\xff", tfm.ErrorCodeInvalidUTF8},
		{strings.Repeat("x", 2049), tfm.ErrorCodeResourceLimit},
	} {
		text := tfm.PlainText(tfm.PlainTextRendererOptions{Origin: check.origin})
		extraction := tfm.ExtractMessage(tfm.MessageExtractorOptions{Origin: check.origin})
		_, parseText := grammar.WithOutput(ctx, text)
		_, parseExtraction := grammar.WithOutput(ctx, extraction)
		_, processText := runtime.Prepare(ctx, text)
		_, processExtraction := runtime.Prepare(ctx, extraction)

		for _, err := range []error{parseText, parseExtraction, processText, processExtraction} {
			var detail *tfm.Error
			if !errors.As(err, &detail) || detail.Code != check.code {
				t.Fatalf("expected %s, got %v", check.code, err)
			}

			if detail.Code == tfm.ErrorCodeResourceLimit && (detail.Resource != "origin_bytes" || detail.Limit == nil || *detail.Limit != 2048 || detail.Actual == nil || *detail.Actual != 2049) {
				t.Fatalf("lost origin limit details: %+v", detail)
			}
		}
	}
}

func TestCombinedOutputsShareOneSyntaxDocument(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())

	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})

	extractOutput := traqruntime.ExtractMessage(traqruntime.MessageExtractorOptions{})
	render := prepare(t, runtime, textOutput)
	extract := prepare(t, runtime, extractOutput)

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

	native := markdown.Combine(textOutput, extractOutput, func(text string, extraction traqruntime.MessageExtraction) (message, error) {
		return message{text: text, extraction: extraction}, nil
	})

	output := markdown.Combine(shared, native, func(doc markdown.SyntaxDocument, result message) (message, error) {
		result.document = doc
		return result, nil
	})

	parser := withOutput(t, grammar, output)
	processor := prepare(t, runtime, output)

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

		want, err := render.Process(ctx, document)
		if err != nil || result.text != want {
			t.Fatalf("render %q, want %q, %v", result.text, want, err)
		}

		expected, err := extract.Process(ctx, document)
		if err != nil || !reflect.DeepEqual(expected, result.extraction) {
			t.Fatalf("extraction %+v, want %+v, %v", result.extraction, expected, err)
		}

		again, err := processor.Process(ctx, document)
		if err != nil || again.document != document || again.text != result.text || !reflect.DeepEqual(again.extraction, result.extraction) {
			t.Fatalf("processing the existing tree changed its identity or results: %+v, %v", again, err)
		}
	}
}

func TestReusedOutputEvaluatesOncePerCall(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})

	calls := 0
	text := textOutput.Map(func(value string) (string, error) {
		calls++
		return value, nil
	})

	upper := text.Map(func(value string) (string, error) {
		return strings.ToUpper(value), nil
	})

	join := func(a, b string) (string, error) { return a + "/" + b, nil }
	both := markdown.Combine(text, upper, join)
	output := markdown.Combine(both, text, join)
	parser := withOutput(t, grammar, output)
	processor := prepare(t, runtime, output)
	plain := withOutput(t, compileGrammar(t, runtime, traqprofile.Minimal()), markdown.AST())

	for i, source := range []string{"one", "two"} {
		input := "**" + source + "**"
		got, err := parser.Parse(ctx, input)
		want := source + "/" + strings.ToUpper(source) + "/" + source
		if err != nil || got != want || calls != 2*i+1 {
			t.Fatalf("result %q, want %q, calls %d: %v", got, want, calls, err)
		}

		document, err := plain.Parse(ctx, input)
		if err != nil {
			t.Fatal(err)
		}

		got, err = processor.Process(ctx, document)
		want = input + "/" + strings.ToUpper(input) + "/" + input
		if err != nil || got != want || calls != 2*i+2 {
			t.Fatalf("processed %q, want %q, calls %d: %v", got, want, calls, err)
		}
	}
}

func TestFailedOutputReturnsZeroAndPreservesTheError(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})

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
	output := markdown.Combine(textOutput, count, func(text string, nodes int) (result, error) {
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

	var missing *markdown.Output[string]
	if _, err := grammar.WithOutput(ctx, missing); err == nil {
		t.Fatal("accepted a nil output")
	}

	options := traqruntime.PlainTextRendererOptions{}
	textOutput := traqruntime.PlainText(options)
	options.Whitespace = traqruntime.WhitespacePolicyPreserve
	preserved := traqruntime.PlainText(options)

	output := markdown.Combine(textOutput, preserved, func(collapsed, expanded string) ([2]string, error) {
		return [2]string{collapsed, expanded}, nil
	})

	parser := withOutput(t, grammar, output)

	const source = "a\n\nb"
	want, err := parser.Parse(ctx, source)
	if err != nil || want[0] != "a b" || !strings.Contains(want[1], "\n") {
		t.Fatalf("different rendering settings: %q %v", want, err)
	}

	sibling := prepare(t, runtime, output)
	if err := sibling.Close(); err != nil {
		t.Fatal(err)
	}

	if got, err := parser.Parse(ctx, source); err != nil || got != want {
		t.Fatalf("prepared result changed after sibling processor closed: %q %v", got, err)
	}

	if got, err := withOutput(t, grammar, output).Parse(ctx, source); err != nil || got != want {
		t.Fatalf("reusing output changed options: %q %v", got, err)
	}
}

func TestNativeOutputIsIndependentOfRuntime(t *testing.T) {
	ctx := t.Context()
	first, second := newRuntime(t), newRuntime(t)
	grammar := compileGrammar(t, first, traqprofile.V1())
	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})
	firstProcessor := prepare(t, first, textOutput)
	secondProcessor := prepare(t, second, textOutput)

	parser := withOutput(t, grammar, markdown.AST())
	doc, err := parser.Parse(ctx, "x")
	if err != nil {
		t.Fatal(err)
	}

	if err := first.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := firstProcessor.Process(ctx, doc); err == nil {
		t.Fatal("closed runtime left its processor open")
	}

	if text, err := secondProcessor.Process(ctx, doc); err != nil || text != "x" {
		t.Fatalf("cross-runtime result %q %v", text, err)
	}

	processor := prepare(t, second, markdown.Combine(textOutput, markdown.AST(), func(text string, got markdown.Document) (string, error) {
		if got != doc {
			return "", errors.New("replaced a compatible document from another runtime")
		}

		return text, nil
	}))

	if text, err := processor.Process(ctx, doc); err != nil || text != "x" {
		t.Fatalf("cross-runtime processor result %q %v", text, err)
	}
}
