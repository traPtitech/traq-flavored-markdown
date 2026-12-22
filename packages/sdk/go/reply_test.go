package markdown

import (
	"context"
	"encoding/binary"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// Return a fixed response after a valid configuration, with the same Wasm
// signature for parsing, syntax and projection. No parser implementation is involved.
func replyParser(t *testing.T, reply []byte) *Parser {
	t.Helper()
	module := []byte{0, 97, 115, 109, 1, 0, 0, 0}
	section := func(id byte, data []byte) {
		module = binary.AppendUvarint(append(module, id), uint64(len(data)))
		module = append(module, data...)
	}

	section(1, []byte{2, 0x60, 0, 1, 0x7f, 0x60, 1, 0x7f, 1, 0x7f})
	section(3, []byte{4, 1, 0, 0, 1})
	section(5, []byte{1, 0, 1})
	section(6, []byte{1, 0x7f, 1, 0x41, 0, 0x0b})
	exports := []byte{6, 6, 'm', 'e', 'm', 'o', 'r', 'y', 2, 0}
	signatures := map[string]wasm.Signature{}
	for index, name := range []string{"input_ptr", "output_ptr", "configure_grammar", "parse", "parse_with_syntax"} {
		exports = append(exports, byte(len(name)))
		exports = append(exports, name...)
		exports = append(exports, 0, byte(min(index, 3)))
		signatures[name] = abiExports[name]
	}
	section(7, exports)

	config := []byte(`{"ok":{"contractId":"test"}}`)
	code := []byte{4}
	for _, body := range [][]byte{
		{0, 0x41, 0x80, 8, 0x0b}, // input_ptr = 1024
		{0, 0x23, 0, 0x0b},       // output_ptr = global 0
		{0, 0x41, byte(len(config)), 0x0b},
		{0, 0x41, byte(len(config)), 0x24, 0, 0x41, byte(len(reply)&127) | 128, byte(len(reply) >> 7), 0x0b},
	} {
		code = append(code, byte(len(body)))
		code = append(code, body...)
	}
	section(10, code)
	data := binary.AppendUvarint([]byte{1, 0, 0x41, 0, 0x0b}, uint64(len(config)+len(reply)))
	section(11, append(append(data, config...), reply...))

	rt, err := wasm.NewRuntime(t.Context(), module, wasm.Artifact{
		ContractID: "test", InputBytes: 1024, OutputBytes: 1024, MemoryPages: 1, Exports: signatures,
	})
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { rt.Close() })
	instance, err := rt.NewInstance(t.Context(), operationConfigureGrammar, "")
	if err != nil {
		t.Fatal(err)
	}

	layout, err := ast.CompileLayout([]byte(`[["node",{"object":[]}]]`), ast.LayoutOptions{})
	if err != nil {
		t.Fatal(err)
	}

	return &Parser{
		instance:    instance,
		layout:      layout,
		payloads:    CombinePayloadFactories(),
		sourceBytes: 1024,
		extensions:  negotiatedExtensions{"test": {id: "test", exports: map[string]struct{}{"parse": {}}}},
	}
}

func emptyFrame() contract.Header {
	header := make(contract.Header, contract.HeaderSize)
	header.SetMagic(contract.DocumentMagic)
	header.SetSource(contract.ExternalSource)
	return header
}

type replyPayload struct{}

func (*replyPayload) NodePayload() {}

func singleNodeFrame() contract.Header {
	frame := append(emptyFrame(), make([]byte, contract.RecordSize)...)
	frame.SetCount(1)
	node := contract.Record(frame[contract.HeaderSize:])
	node.SetParent(contract.RootID)
	node.SetEnd(1)
	return frame
}

func TestHostPayloadFailureDoesNotCloseParser(t *testing.T) {
	parser := replyParser(t, singleNodeFrame())
	var detail *Error
	if _, err := parser.Parse(t.Context(), ""); !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidDocument {
		t.Fatalf("missing payload factory: %v", err)
	}

	parser.payloads = func(string) Payload { return &replyPayload{} }
	if _, err := parser.Parse(t.Context(), ""); err != nil {
		t.Fatalf("parse after host failure: %v", err)
	}
}

func TestCanceledPayloadBindingDoesNotPublishDocument(t *testing.T) {
	parser := replyParser(t, singleNodeFrame())
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	parser.payloads = func(string) Payload {
		cancel()
		return &replyPayload{}
	}

	doc, err := parser.Parse(ctx, "")
	var detail *Error
	if doc != nil || !errors.Is(err, context.Canceled) || !errors.As(err, &detail) || detail.Code != ErrorCodeCanceled {
		t.Fatalf("canceled binding: document=%v err=%v", doc, err)
	}

	if _, err := parser.Parse(t.Context(), ""); err != nil {
		t.Fatalf("parse after canceled binding: %v", err)
	}
}

func TestMalformedFrameDoesNotInvokePayloadFactory(t *testing.T) {
	frame := singleNodeFrame()
	frame.SetSyntax(2)
	parser := replyParser(t, append(frame, 0, 1))
	parser.payloads = func(string) Payload {
		t.Fatal("malformed syntax reached the payload factory")
		return nil
	}

	var detail *Error
	if _, err := parser.ParseWithSyntax(t.Context(), ""); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError {
		t.Fatalf("malformed syntax: %v", err)
	}
}

func TestMalformedReplyClosesParser(t *testing.T) {
	ctx := t.Context()
	broken := emptyFrame()
	broken.SetCount(1)
	syntax := emptyFrame()
	syntax.SetSyntax(1)
	mixed := emptyFrame()
	mixed.SetResults(2)

	var target string
	projection := wasm.ProjectWasm(&target, wasm.WasmExtension{Name: "test", ID: "test"},
		wasm.Operation{Export: "parse", Result: "processing", Params: []string{"i32"}}, "test", nil,
		func(string, []byte) (string, error) { return "unexpected", nil })
	for _, tc := range []struct {
		name  string
		reply []byte
		call  func(*Parser) error
	}{
		{"truncated document", broken, func(p *Parser) error { _, err := p.Parse(ctx, ""); return err }},
		{"invalid syntax", append(syntax, 1), func(p *Parser) error { _, err := p.ParseInlineWithSyntax(ctx, ""); return err }},
		{"native result count", []byte(`{"ok":{"results":[]}}`), func(p *Parser) error { return p.Process(ctx, "", projection) }},
		{"mixed result count", append(mixed, '[', ']'), func(p *Parser) error {
			var document *Document
			return p.ProcessInline(ctx, "", projection, AST(&document))
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := replyParser(t, tc.reply)
			var detail *Error
			if err := tc.call(parser); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError {
				t.Fatalf("malformed reply: %v", err)
			}
			if _, err := parser.Parse(ctx, ""); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
				t.Fatalf("parser reused after malformed reply: %v", err)
			}
		})
	}
}

func TestProcessCancellationDuringProjection(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		parser := replyParser(t, emptyFrame())
		for expected, code := range map[error]ErrorCode{context.Canceled: ErrorCodeCanceled, context.DeadlineExceeded: ErrorCodeDeadlineExceeded} {
			for _, last := range []bool{true, false} {
				ctx, cancel := context.WithTimeout(t.Context(), time.Second)
				count := 42
				var document *Document
				interrupt := Project(&count, func(*Document) (int, error) {
					if expected == context.Canceled {
						cancel()
					} else {
						<-ctx.Done()
					}
					return 1, nil
				})
				outputs := []Output{interrupt, AST(&document)}
				if last {
					outputs[0], outputs[1] = outputs[1], outputs[0]
				}

				err := parser.Process(ctx, "", outputs...)
				cancel()
				var detail *Error
				if !errors.Is(err, expected) || !errors.As(err, &detail) || detail.Code != code || detail.Operation != operationParse.OperationName() || count != 42 || document != nil {
					t.Errorf("cancellation %v (last=%t): count=%d doc=%v err=%v", expected, last, count, document, err)
				}
			}
		}

		failure := errors.New("caller error")
		var count int
		err := parser.Process(t.Context(), "", Project(&count, func(*Document) (int, error) { return 1, failure }))
		if err != failure || count != 0 {
			t.Fatalf("changed projection error or destination: %v, %d", err, count)
		}
		if _, err := parser.Parse(t.Context(), ""); err != nil {
			t.Fatalf("parse after projection failure: %v", err)
		}
	})
}
