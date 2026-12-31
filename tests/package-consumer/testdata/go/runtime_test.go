package consumer

import (
	"testing"

	"github.com/traPtitech/traq-flavored-markdown"
	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
)

func TestBundledRuntime(t *testing.T) {
	ctx := t.Context()
	runtime, err := tfm.NewRuntime(ctx)
	if err != nil {
		t.Fatal(err)
	}

	release := func(close func() error) {
		t.Cleanup(func() {
			if err := close(); err != nil {
				t.Error(err)
			}
		})
	}

	release(runtime.Close)

	grammar, err := runtime.Compile(ctx, tfm.V1())
	if err != nil {
		t.Fatal(err)
	}
	release(grammar.Close)

	plain := tfm.PlainText(tfm.PlainTextRendererOptions{})
	strong := tfm.AST().WithSyntax().Map(func(document tfm.SyntaxDocument) (bool, error) {
		node := document.Children()[0]
		_, found := document.SyntaxFor(node)
		payload, err := node.PayloadAs[commonmark.Strong]()
		return found && payload != nil, err
	})

	output := tfm.Combine(plain, strong, func(text string, ok bool) (string, error) {
		if !ok {
			t.Error("missing strong payload or syntax")
		}

		return text, nil
	})
	parser, err := grammar.WithOutput(ctx, output)
	if err != nil {
		t.Fatal(err)
	}
	release(parser.Close)

	const source = "**outside workspace**"
	text, err := parser.ParseInline(ctx, source)
	if err != nil || text != "outside workspace" {
		t.Fatalf("render: %q %v", text, err)
	}

	reader, err := grammar.WithOutput(ctx, tfm.AST().WithSyntax())
	if err != nil {
		t.Fatal(err)
	}
	release(reader.Close)

	doc, err := reader.ParseInline(ctx, source)
	if err != nil {
		t.Fatal(err)
	}

	processor, err := runtime.Prepare(ctx, output)
	if err != nil {
		t.Fatal(err)
	}
	release(processor.Close)

	if result, err := processor.Process(ctx, doc); err != nil || result != text {
		t.Fatalf("process: %q %v", result, err)
	}
}
