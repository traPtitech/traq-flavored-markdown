package integration

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func prepare[T any](t *testing.T, runtime *traqruntime.Runtime, output markdown.OutputSource[T]) *markdown.Processor[T] {
	t.Helper()
	processor, err := runtime.Prepare(t.Context(), output)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { processor.Close() })
	return processor
}

func TestProcessorValidatesInputsBeforeRunningHostSteps(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	plain, err := withOutput(t, grammar, markdown.AST()).Parse(ctx, "**text**")
	if err != nil {
		t.Fatal(err)
	}

	syntax, err := withOutput(t, grammar, markdown.AST().WithSyntax()).Parse(ctx, "**text**")
	if err != nil {
		t.Fatal(err)
	}

	calls := 0
	observed := markdown.AST().Map(func(document markdown.Document) (markdown.Document, error) {
		calls++
		return document, nil
	})

	output := markdown.Combine(observed, markdown.AST().WithSyntax(), func(doc markdown.Document, syntax markdown.SyntaxDocument) (markdown.Document, error) {
		if doc != syntax {
			return nil, errors.New("syntax belongs to another tree")
		}

		return doc, nil
	})

	processor := prepare(t, runtime, output)
	var detail *markdown.Error
	if result, err := processor.Process(ctx, nil); result != nil || !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeInvalidDocument {
		t.Fatalf("missing document: %v %v", result, err)
	}

	if result, err := processor.Process(ctx, plain); result != nil || !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeMissingSyntax || detail.Operation != "process" {
		t.Fatalf("missing syntax: %v %v", result, err)
	}

	base, err := markdown.NewRuntime(ctx, readWasm(t), markdown.RuntimeOptions{Payloads: markdown.CombinePayloadFactories()})
	if err != nil {
		t.Fatal(err)
	}

	defer base.Close()

	foreign := prepare(t, traqruntime.AttachProcessing(base), observed)
	if result, err := foreign.Process(ctx, syntax); result != nil || !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeInvalidDocument || len(detail.NodePath) == 0 {
		t.Fatalf("missing payload schema: %v %v", result, err)
	}

	if _, err := base.Prepare(ctx, traqruntime.UnembedReferences()); !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeContractMismatch {
		t.Fatalf("prepared a native output without its extension: %v", err)
	}

	if calls != 0 {
		t.Fatal("ran host steps on invalid input")
	}

	if got, err := processor.Process(ctx, syntax); err != nil || got != syntax || calls != 1 {
		t.Fatalf("valid document after failure: %v %v, calls %d", got, err, calls)
	}
}

func TestProcessorRecoveryReentryAndOwnership(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	parser := withOutput(t, grammar, markdown.AST())

	outer, err := parser.Parse(ctx, "**outer**")
	if err != nil {
		t.Fatal(err)
	}

	inner, err := parser.ParseInline(ctx, "inner")
	if err != nil {
		t.Fatal(err)
	}

	if err := grammar.Close(); err != nil {
		t.Fatal(err)
	}

	textOutput := traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})

	failure := errors.New("caller error")
	var processor *markdown.Processor[string]
	attempts := 0
	output := textOutput.Map(func(text string) (string, error) {
		attempts++
		if attempts == 1 {
			return "discard", failure
		}

		if text == "inner" {
			return text, nil
		}

		nested, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()

		result, err := processor.Process(nested, inner)
		if err != nil {
			return "", err
		}

		return text + "/" + result, processor.Close()
	})

	processor = prepare(t, runtime, output.Map(func(text string) (string, error) { return text + "!", nil }))
	sibling := prepare(t, runtime, textOutput)
	host := prepare(t, runtime, markdown.AST())

	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if got, err := processor.Process(canceled, outer); got != "" || !errors.Is(err, context.Canceled) || attempts != 0 {
		t.Fatalf("canceled: %q %v, attempts %d", got, err, attempts)
	}

	if got, err := processor.Process(ctx, outer); got != "" || err != failure {
		t.Fatalf("host failure: %q %v", got, err)
	}

	if got, err := processor.Process(ctx, outer); got != "outer/inner!!" || err != nil {
		t.Fatalf("reentry after failure: %q %v", got, err)
	}

	var detail *markdown.Error
	if got, err := processor.Process(ctx, outer); got != "" || !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
		t.Fatalf("closed processor: %q %v", got, err)
	}

	if got, err := sibling.Process(ctx, outer); got != "outer" || err != nil {
		t.Fatalf("sibling: %q %v", got, err)
	}

	if got, err := host.Process(ctx, outer); got != outer || err != nil {
		t.Fatalf("host output: %v %v", got, err)
	}

	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := sibling.Process(ctx, outer); !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
		t.Fatalf("native processor after runtime close: %v", err)
	}

	if _, err := host.Process(ctx, outer); !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
		t.Fatalf("host processor after runtime close: %v", err)
	}

	if _, err := runtime.Prepare(ctx, markdown.AST()); !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeDisposed {
		t.Fatalf("prepared after runtime close: %v", err)
	}

	if err := processor.Close(); err != nil || outer.Source() != "**outer**" {
		t.Fatalf("closing twice: source %q, error %v", outer.Source(), err)
	}
}

func TestProcessorClosedDuringForeignDocumentValidation(t *testing.T) {
	ctx := t.Context()
	grammar := compileGrammar(t, newRuntime(t), traqprofile.V1())
	document, err := withOutput(t, grammar, markdown.AST()).Parse(ctx, "abc")
	if err != nil {
		t.Fatal(err)
	}

	for _, owner := range []string{"processor", "runtime"} {
		t.Run(owner, func(t *testing.T) {
			var closeOwner func() error
			options := traqprofile.RuntimeOptions()
			options.Payloads = func(kind string) markdown.Payload {
				if err := closeOwner(); err != nil {
					t.Fatal(err)
				}

				return traqprofile.NewPayload(kind)
			}

			receiver, err := markdown.NewRuntime(ctx, readWasm(t), options)
			if err != nil {
				t.Fatal(err)
			}
			defer receiver.Close()

			output := markdown.AST().Map(func(markdown.Document) (int, error) {
				t.Fatal("host callback ran after close")
				return 0, nil
			})

			processor, err := receiver.Prepare(ctx, output)
			if err != nil {
				t.Fatal(err)
			}
			defer processor.Close()

			closeOwner = processor.Close
			if owner == "runtime" {
				closeOwner = receiver.Close
			}

			var detail *markdown.Error
			if _, err := processor.Process(ctx, document); !errors.As(err, &detail) ||
				detail.Code != markdown.ErrorCodeDisposed || detail.Operation != "process" {
				t.Fatalf("process after %s close: %v", owner, err)
			}
		})
	}
}
