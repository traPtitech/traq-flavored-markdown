package integration

import (
	"context"
	"errors"
	"sync"
	"testing"

	commonmark "github.com/traPtitech/traq-flavored-markdown/packages/plugins/commonmark/go"
	traq "github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestRuntimeOwnership(t *testing.T) {
	ctx := t.Context()
	wasm := readWasm(t)

	runtime, err := markdown.NewRuntime(ctx, wasm, traqprofile.RuntimeOptions())

	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { runtime.Close() })

	compiled := compileGrammar(t, runtime, traqprofile.V1())
	traqParser := withOutput(t, compiled, markdown.AST())
	sibling := withOutput(t, compiled, markdown.AST().WithSyntax())
	common := withOutput(t, compileGrammar(t, runtime, traqprofile.CommonMark()), markdown.AST())

	for parser, kind := range map[*markdown.Parser[markdown.Document]]string{
		traqParser: traq.StampName,
		common:     commonmark.TextName,
	} {
		doc, err := parser.ParseInline(ctx, ":stamp:")

		if err != nil {
			t.Fatal(err)
		}

		if doc.Children()[0].Kind() != kind {
			t.Fatal("parser grammars were shared")
		}
	}

	empty, err := traqprofile.GrammarOf()
	if err != nil {
		t.Fatal(err)
	}

	_, err = runtime.Compile(ctx, empty)
	var failure *markdown.Error
	if !errors.As(err, &failure) || failure.Code != markdown.ErrorCodeInvalidGrammar ||
		failure.Message != "missing registration: text provider" {
		t.Fatalf("expected the empty grammar to have no text provider, got %v", err)
	}

	canceled, cancel := context.WithCancel(ctx)
	cancel()

	if _, err := runtime.Compile(canceled, traqprofile.V1()); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled compilation: %v", err)
	}

	if _, err := compiled.WithOutput(canceled, markdown.AST()); !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled parser creation: %v", err)
	}

	if err := traqParser.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := sibling.Parse(ctx, "still open"); err != nil {
		t.Fatal(err)
	}

	if err := compiled.Close(); err != nil {
		t.Fatal(err)
	}

	if doc, err := sibling.Parse(ctx, "closed"); err == nil || doc != nil {
		t.Fatalf("closed grammar kept its parser alive: %v %v", doc, err)
	}

	if _, err := compiled.WithOutput(ctx, markdown.AST()); err == nil {
		t.Fatal("closed grammar created a parser")
	}

	if _, err := common.Parse(ctx, "still open"); err != nil {
		t.Fatal(err)
	}

	// Creation and parsing share only the compiled module, including after a failure or Close.
	var wg sync.WaitGroup

	for i := 0; i < 4; i++ {
		wg.Add(1)

		go func() {
			defer wg.Done()
			grammar, err := runtime.Compile(ctx, traqprofile.V1())
			if err != nil {
				t.Error(err)
				return
			}

			defer grammar.Close()

			p, err := grammar.WithOutput(ctx, markdown.AST())
			if err != nil {
				t.Error(err)
				return
			}

			if _, err := p.Parse(ctx, "**parallel**"); err != nil {
				t.Error(err)
			}
		}()
	}

	wg.Wait()

	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}

	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := common.Parse(ctx, "closed"); err == nil {
		t.Fatal("Runtime.Close left a parser open")
	}

	if _, err := runtime.Compile(ctx, traqprofile.V1()); err == nil {
		t.Fatal("closed Runtime compiled a grammar")
	}

	if err := common.Close(); err != nil {
		t.Fatal(err)
	}
}
