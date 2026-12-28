package traqruntime

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

func TestRuntimeWithAnotherExtension(t *testing.T) {
	ctx := t.Context()
	extension := spi.WasmExtension{
		Name: "test.plain-text",
		ID:   strings.Repeat("0", len(processingExtensionID)),
		Exports: map[string]spi.Signature{
			"configure_processor": {Results: []string{"i32"}},
			"process":             {Results: []string{"i32"}},
		},
	}

	// Keep the Wasm data section lengths and offsets intact.
	replaced := bytes.ReplaceAll(bundledWasm, []byte(processingExtensionName), []byte(extension.Name))
	wasm := bytes.ReplaceAll(replaced, []byte(processingExtensionID), []byte(extension.ID))
	base, err := markdown.NewRuntime(ctx, wasm, markdown.RuntimeOptions{Payloads: markdown.CombinePayloadFactories(), Extensions: []spi.WasmExtension{ProcessingExtension(), extension}})
	if err != nil {
		t.Fatal(err)
	}

	runtime := AttachProcessing(base)
	defer runtime.Close()

	if runtime.Capabilities().Processing || !base.Capabilities().Supports(extension) {
		t.Fatal("negotiated the wrong extension")
	}

	_, err = runtime.Prepare(ctx, ExtractMessage(MessageExtractorOptions{}))
	var detail *markdown.Error
	if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeContractMismatch {
		t.Fatalf("expected an unavailable extension, got %v", err)
	}

	grammar, err := runtime.Compile(ctx, traqprofile.V1())
	if err != nil {
		t.Fatal(err)
	}

	defer grammar.Close()

	parser, err := grammar.WithOutput(ctx, markdown.AST())
	if err != nil {
		t.Fatal(err)
	}

	defer parser.Close()

	parseOperation := spi.Operation{Name: "parse", Export: "parse", Input: "text", Params: []string{"i32"}}
	wrongContract := extension
	wrongContract.ID = processingExtensionID

	for _, check := range []struct {
		extension spi.WasmExtension
		operation spi.Operation
		code      markdown.ErrorCode
	}{
		{wrongContract, operationPrepareParser, markdown.ErrorCodeContractMismatch},
		{extension, parseOperation, markdown.ErrorCodeInvalidRequest},
	} {
		ops := outputOperations
		ops.Parser.Prepare = check.operation
		job := wireDocumentProjection{PlainText: &wireDocumentProjectionPlainText{}}
		output := markdown.NativeOutput(check.extension, ops, job.request, func(_ string, raw []byte) (string, error) { return decodeText(raw) })
		_, err := grammar.WithOutput(ctx, output)
		var detail, cause *markdown.Error
		if !errors.As(err, &detail) || detail.Code != check.code || detail.Operation != "withOutput" ||
			!errors.As(detail.Cause, &cause) || cause.Operation != check.operation.Name {
			t.Errorf("expected %s from %s, got %v", check.code, check.operation.Name, err)
		}
	}

	document, err := parser.Parse(ctx, "")
	if err != nil {
		t.Fatal(err)
	}

	session, err := base.OpenExtension(ctx, extension, operationConfigureProcessor, map[string]any{"jobs": []any{}})
	if err != nil {
		t.Fatal(err)
	}

	defer session.Close()

	_, err = spi.CallExtension(ctx, session, parseOperation, "", decodeJSON[string], 0)
	if !errors.As(err, &detail) || detail.Code != markdown.ErrorCodeInvalidRequest {
		t.Fatalf("expected an out-of-contract operation error, got %v", err)
	}

	result, err := spi.CallDocument(ctx, session, operationProcess, document, func(raw []byte) (int, error) {
		if err := session.CheckOpen(ctx); err != nil {
			return 0, err
		}
		if !bytes.HasPrefix(raw, []byte("TFMR")) {
			return 0, fmt.Errorf("expected a processing frame, got %q", raw)
		}

		return len(raw), nil
	})
	if err != nil || result == 0 {
		t.Fatalf("reply length = %d, error = %v", result, err)
	}
}
