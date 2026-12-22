package markdown

import (
	"context"
	"encoding/binary"
	"encoding/json"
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
		DecodeError: decodeWireError,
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

func replyFrame(document, syntax []byte, results string) contract.Reply {
	reply := make(contract.Reply, contract.ReplySize)
	reply.SetMagic(contract.ReplyMagic)
	reply.SetDocument(uint32(len(document)))
	reply.SetSyntax(uint32(len(syntax)))
	reply.SetResults(uint32(len(results)))

	reply = append(reply, document...)
	reply = append(reply, syntax...)
	return append(reply, results...)
}

func textProjection(target *string) Output {
	return wasm.ProjectWasm(target, wasm.WasmExtension{Name: "test", ID: "test"},
		wasm.Operation{Export: "parse", Result: "processing", Params: []string{"i32"}}, "test", nil,
		func(_ string, raw []byte) (string, error) { return decodeJSON[string](raw) })
}

func TestProjectionReplySections(t *testing.T) {
	for _, withAST := range []bool{false, true} {
		var frame []byte
		var document *Document
		var first, second string
		outputs := []Output{textProjection(&first), textProjection(&second)}

		if withAST {
			frame = emptyFrame()
			outputs = append(outputs, AST(&document))
		}

		parser := replyParser(t, replyFrame(frame, nil, `["a","b"]`))
		if err := parser.Process(t.Context(), "日", outputs...); err != nil {
			t.Fatal(err)
		}

		if first != "a" || second != "b" || (document != nil) != withAST || withAST && document.Source() != "日" {
			t.Fatalf("ast=%t: projections = %q, %q, %v", withAST, first, second, document)
		}
	}
}

func TestSyntaxReplyWithAndWithoutProjections(t *testing.T) {
	syntax := []byte{1, 1, 0, 3, 0, 0}
	for _, results := range []string{"", `["text"]`} {
		parser := replyParser(t, replyFrame(singleNodeFrame(), syntax, results))
		parser.payloads = func(string) Payload { return &replyPayload{} }

		var parsed *ParsedSyntax
		var err error
		if results == "" {
			parsed, err = parser.ParseWithSyntax(t.Context(), "日")
		} else {
			var target string
			var parts []json.RawMessage
			jobs := []*wasm.Projection{wasm.Describe(textProjection(&target)).Native}
			parsed, parts, err = parser.projectWasm(t.Context(), "日", parseDocumentMode, jobs, documentWithSyntax)
			if err == nil && (len(parts) != 1 || string(parts[0]) != `"text"`) {
				t.Fatalf("missing projection: %s", parts)
			}
		}

		if err != nil {
			t.Fatal(err)
		}

		document := parsed.Document()
		node, _ := document.NodeAt(0)
		record, ok := parsed.SyntaxFor(node)
		if !ok || len(record.Content) != 1 || record.Content[0] != (SyntaxSpan{End: 3}) {
			t.Fatalf("missing syntax: %+v", record)
		}

		encoded, err := parser.layout.Encode(document)
		want := singleNodeFrame()
		want.SetSource(3)
		if err != nil || encoded != string(want)+"日" {
			t.Fatalf("forwarded frame contains response data: %x, %v", encoded, err)
		}
	}
}

func TestEmptyProjectionResultsAreDistinctFromSyntaxOnly(t *testing.T) {
	parser := replyParser(t, nil)
	doc, syntax := emptyFrame(), []byte{0}
	syntaxOnly := replyFrame(doc, syntax, "")

	reply, err := parser.readParseReply(syntaxOnly, "", documentWithSyntax, nil)
	if err != nil || reply.parts != nil {
		t.Fatalf("syntax-only reply: %v, %v", reply.parts, err)
	}

	if _, err := parser.readParseReply(replyFrame(doc, syntax, "[]"), "", documentWithSyntax, nil); err == nil {
		t.Fatal("accepted a results array in a syntax-only reply")
	}

	for _, tc := range []struct {
		output documentOutput
		doc    []byte
		syntax []byte
	}{
		{noDocument, nil, nil},
		{documentOnly, doc, nil},
		{documentWithSyntax, doc, syntax},
	} {
		read := func(results string) (parseReply, error) {
			frame := replyFrame(tc.doc, tc.syntax, results)
			return parser.readParseReply(frame, "", tc.output, new(0))
		}

		reply, err := read("[]")
		if err != nil || reply.parts == nil || len(reply.parts) != 0 {
			t.Fatalf("empty projection results: %v, %v", reply.parts, err)
		}

		for _, results := range []string{"", "null", "{}", "[1]"} {
			if _, err := read(results); err == nil {
				t.Errorf("accepted %q as an empty projection array", results)
			}
		}
	}
}

func TestParseReplyBoundaries(t *testing.T) {
	parser := replyParser(t, nil)
	read := func(raw []byte) error {
		_, err := parser.readParseReply(raw, "日", documentWithSyntax, new(1))
		return err
	}

	doc := emptyFrame()
	doc.SetSource(3)
	doc = append(doc, "日"...)
	frame := replyFrame(doc, []byte{0}, `["text"]`)
	if err := read(frame); err != nil {
		t.Fatal(err)
	}

	for end := range len(frame) {
		if err := read(frame[:end]); err == nil {
			t.Errorf("accepted truncation at %d", end)
		}
	}

	if err := read(append(frame, 0)); err == nil {
		t.Error("accepted trailing data")
	}

	for _, set := range []func(contract.Reply, uint32){
		contract.Reply.SetMagic, contract.Reply.SetDocument, contract.Reply.SetSyntax, contract.Reply.SetResults,
	} {
		bad := replyFrame(doc, []byte{0}, `["text"]`)
		set(bad, ^uint32(0))
		if err := read(bad); err == nil {
			t.Errorf("accepted corrupt header %x", bad[:contract.ReplySize])
		}
	}

	for _, raw := range []contract.Reply{
		replyFrame(nil, []byte{0}, `["text"]`),
		replyFrame(doc, nil, `["text"]`),
		replyFrame(doc, []byte{0}, ""),
		replyFrame(doc, []byte{1, 5, 1, 1, 3}, `["text"]`),
		replyFrame(doc, []byte{0}, `["first","extra"]`),
		replyFrame(append(emptyFrame(), 0), []byte{0}, `["text"]`),
	} {
		if err := read(raw); err == nil {
			t.Errorf("accepted invalid mixed response %x", raw)
		}
	}

	if _, err := parser.readParseReply(frame, "月", documentWithSyntax, new(1)); err == nil {
		t.Fatal("accepted another document's source")
	}
}

func TestParseErrorsStillUseJSON(t *testing.T) {
	parser := replyParser(t, []byte(`{"error":{"code":"invalid_request","message":"bad input"}}`))
	var target string
	_, docErr := parser.Parse(t.Context(), "")
	_, syntaxErr := parser.ParseWithSyntax(t.Context(), "")
	projectionErr := parser.Process(t.Context(), "", textProjection(&target))

	for _, err := range []error{docErr, syntaxErr, projectionErr} {
		var detail *Error
		if !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidRequest || detail.Message != "bad input" {
			t.Errorf("expected recoverable JSON diagnostic: %v", err)
		}
	}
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
	parser := replyParser(t, replyFrame(singleNodeFrame(), []byte{0, 1}, ""))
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
	target := "unchanged"
	projection := textProjection(&target)
	parseSyntax := func(p *Parser) error { _, err := p.ParseInlineWithSyntax(ctx, ""); return err }
	native := func(p *Parser) error { return p.Process(ctx, "", projection) }
	mixed := func(p *Parser) error {
		var document *Document
		return p.ProcessInline(ctx, "", projection, AST(&document))
	}

	for _, tc := range []struct {
		name  string
		reply []byte
		call  func(*Parser) error
	}{
		{"truncated document", broken, func(p *Parser) error { _, err := p.Parse(ctx, ""); return err }},
		{"wrapped document", replyFrame(emptyFrame(), nil, ""), func(p *Parser) error { _, err := p.Parse(ctx, ""); return err }},
		{"bare syntax document", emptyFrame(), parseSyntax},
		{"invalid syntax", replyFrame(emptyFrame(), []byte{1}, ""), parseSyntax},
		{"absent syntax", replyFrame(emptyFrame(), nil, ""), parseSyntax},
		{"syntax without document", replyFrame(nil, []byte{0}, ""), parseSyntax},
		{"unexpected results", replyFrame(emptyFrame(), []byte{0}, "[]"), parseSyntax},
		{"old JSON success", []byte(`{"ok":{"results":["a"]}}`), native},
		{"native result count", replyFrame(nil, nil, "[]"), native},
		{"native unexpected document", replyFrame(emptyFrame(), nil, `["a"]`), native},
		{"non-array results", replyFrame(nil, nil, `{"value":"a"}`), native},
		{"duplicate field", replyFrame(nil, nil, `[{"x":1,"x":2}]`), native},
		{"malformed string", replyFrame(nil, nil, `["\ud800"]`), native},
		{"absent document", replyFrame(nil, nil, `["a"]`), mixed},
		{"absent results", replyFrame(emptyFrame(), nil, ""), mixed},
		{"unexpected syntax", replyFrame(emptyFrame(), []byte{0}, `["a"]`), mixed},
		{"mixed result count", replyFrame(emptyFrame(), nil, "[]"), mixed},
		{"truncated nested document", replyFrame(broken, nil, `["a"]`), mixed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := replyParser(t, tc.reply)
			var detail *Error
			if err := tc.call(parser); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError || target != "unchanged" {
				t.Fatalf("malformed reply: %v, target: %q", err, target)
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
