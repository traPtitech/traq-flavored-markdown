package integration

import (
	"context"
	"testing"
	"time"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestPayloadFactoryMayReenterParser(t *testing.T) {
	ctx := t.Context()

	var parser *markdown.Parser[markdown.Document]
	entered := false
	options := traqprofile.RuntimeOptions()
	options.Payloads = func(kind string) markdown.Payload {
		if !entered {
			entered = true
			nestedCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()

			nested, err := parser.ParseInline(nestedCtx, "inner")
			if err != nil || nested.Source() != "inner" {
				t.Fatalf("nested parse failed: %v", err)
			}
		}

		return traqprofile.NewPayload(kind)
	}

	runtime, err := markdown.NewRuntime(ctx, readWasm(t), options)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { runtime.Close() })

	grammar := compileGrammar(t, runtime, traqprofile.V1())
	parser = withOutput(t, grammar, markdown.AST())

	document, err := parser.Parse(ctx, "outer")
	if err != nil || !entered || document.Source() != "outer" {
		t.Fatalf("outer parse failed: %v", err)
	}
}

func TestMapMayReenterAndCloseItsOwnParser(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	sibling := withOutput(t, grammar, markdown.AST())

	renderer, err := runtime.NewPlainTextRenderer(ctx, traqruntime.PlainTextRendererOptions{})
	if err != nil {
		t.Fatal(err)
	}

	var parser *markdown.Parser[string]
	output := renderer.Map(func(text string) (string, error) {
		if text == "inner" {
			return text, nil
		}

		nestedCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()

		inner, err := parser.ParseInline(nestedCtx, "inner")
		if err != nil {
			return "", err
		}

		return text + "/" + inner, parser.Close()
	})

	parser = withOutput(t, grammar, output.Map(func(value string) (string, error) {
		return value + "!", nil
	}))

	if got, err := parser.Parse(ctx, "outer"); err != nil || got != "outer/inner!!" {
		t.Fatalf("reentrant result %q: %v", got, err)
	}

	if got, err := parser.Parse(ctx, "closed"); err == nil || got != "" {
		t.Fatalf("closed parser returned %q: %v", got, err)
	}

	if _, err := sibling.Parse(ctx, "still open"); err != nil {
		t.Fatal(err)
	}
}
