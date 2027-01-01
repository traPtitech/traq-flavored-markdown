package markdown

import (
	"context"
	"encoding/binary"
	"errors"
	"slices"
	"testing"
	"testing/synctest"
	"time"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Return a fixed response after a valid configuration, including the two-argument
// prepared parse entry point. All configuration calls rewind the output pointer.
func replyGrammar(t *testing.T, reply []byte) *CompiledGrammar {
	t.Helper()
	module := []byte{0, 97, 115, 109, 1, 0, 0, 0}
	section := func(id byte, data []byte) {
		module = binary.AppendUvarint(append(module, id), uint64(len(data)))
		module = append(module, data...)
	}

	section(1, []byte{3, 0x60, 0, 1, 0x7f, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 1, 0x7f})
	section(3, []byte{7, 1, 0, 0, 1, 1, 2, 0})
	section(5, []byte{1, 0, 1})
	section(6, []byte{1, 0x7f, 1, 0x41, 0, 0x0b})
	exports := []byte{11, 6, 'm', 'e', 'm', 'o', 'r', 'y', 2, 0}
	signatures := map[string]wasm.Signature{}
	indices := []byte{0, 1, 2, 3, 3, 4, 4, 5, 2, 6}
	for index, name := range []string{
		"input_ptr", "output_ptr", "configure_grammar", "parse", "parse_with_syntax",
		"prepare_parser", "drop_parser", "parse_prepared", "configure_processor", "process",
	} {
		exports = append(exports, byte(len(name)))
		exports = append(exports, name...)
		exports = append(exports, 0, indices[index])
		signatures[name] = abiExports[name]
	}

	operations := map[string]struct{}{}
	for _, op := range []wasm.Operation{replyOps.Prepare, replyOps.Parse, replyOps.Drop, processOps.Configure, processOps.Process} {
		signatures[op.Export] = wasm.Signature{Params: op.Params, Results: []string{"i32"}}
		operations[op.Export] = struct{}{}
	}

	section(7, exports)

	config := []byte(`{"ok":{"contractId":"test"}}`)
	configure := []byte{0, 0x41, 0, 0x24, 0, 0x41, byte(len(config)), 0x0b}
	parse := []byte{0, 0x41, byte(len(config)), 0x24, 0, 0x41, byte(len(reply)&127) | 128, byte(len(reply) >> 7), 0x0b}
	code := []byte{7}
	for _, body := range [][]byte{
		{0, 0x41, 0x80, 8, 0x0b},
		{0, 0x23, 0, 0x0b},
		configure, parse, configure, parse, parse,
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

	owner := &Runtime{runtime: rt, extensions: negotiatedExtensions{"test": {id: "test", exports: operations}}}
	owner.codec, err = wasm.Bind(&rt.Scope, &documentCodec{layout: layout, payloads: CombinePayloadFactories()})
	if err != nil {
		t.Fatal(err)
	}

	grammar, err := owner.bindGrammar(instance)
	if err != nil {
		t.Fatal(err)
	}

	return grammar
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

var replyOps = wasm.ParserOperations{
	Prepare: wasm.Operation{Export: "prepare_parser", Input: "json", Params: []string{"i32"}, Result: "configuration", Configuration: true},
	Parse:   wasm.Operation{Export: "parse_prepared", Input: "text", Params: []string{"i32", "i32"}, Result: "processing"},
	Drop:    wasm.Operation{Export: "drop_parser", Input: "text", Params: []string{"i32"}, Result: "configuration", Configuration: true},
}

var processOps = wasm.ProcessorOperations{
	Configure: wasm.Operation{Export: "configure_processor", Input: "json", Result: "configuration", Configuration: true},
	Process:   wasm.Operation{Export: "process", Input: "document", Result: "processing"},
}

func replyRequest() (any, error) { return "test", nil }

func textProjection() Output[string] {
	return NativeOutput(wasm.WasmExtension{Name: "test", ID: "test"}, spi.OutputOperations{Parser: replyOps, Processor: processOps}, replyRequest,
		func(_ string, raw []byte) (string, error) { return decodeJSON[string](raw) })
}

func parserFor[T any](t *testing.T, g *CompiledGrammar, out OutputSource[T]) *Parser[T] {
	t.Helper()
	parser, err := g.WithOutput(t.Context(), out)
	if err != nil {
		t.Fatal(err)
	}

	return parser
}

func TestRejectsInvalidParserOperationsBeforePreparing(t *testing.T) {
	g := replyGrammar(t, replyFrame(nil, nil, `["ok"]`))
	extension := wasm.WasmExtension{Name: "test", ID: "test"}
	for _, tc := range []struct {
		name   string
		change func(*wasm.ParserOperations)
	}{
		{"swapped configuration operations", func(ops *wasm.ParserOperations) { ops.Prepare, ops.Drop = ops.Drop, ops.Prepare }},
		{"duplicate exports", func(ops *wasm.ParserOperations) { ops.Drop.Export = ops.Prepare.Export }},
		{"wrong export signatures", func(ops *wasm.ParserOperations) {
			ops.Parse.Export, ops.Drop.Export = ops.Drop.Export, ops.Parse.Export
		}},
		{"invalid parameter type", func(ops *wasm.ParserOperations) { ops.Prepare.Params = []string{"i64"} }},
		{"missing mode", func(ops *wasm.ParserOperations) { ops.Parse.Params = []string{"i32"} }},
		{"invalid parse input", func(ops *wasm.ParserOperations) { ops.Parse.Input = "document" }},
		{"invalid parse result", func(ops *wasm.ParserOperations) { ops.Parse.Result = "document" }},
		{"invalid drop result", func(ops *wasm.ParserOperations) { ops.Drop.Result = "processing" }},
		{"missing configuration check", func(ops *wasm.ParserOperations) { ops.Prepare.Configuration = false }},
		{"parse as configuration", func(ops *wasm.ParserOperations) { ops.Parse.Configuration = true }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ops := replyOps
			tc.change(&ops)
			out := NativeOutput(extension, spi.OutputOperations{Parser: ops}, replyRequest, func(string, []byte) (string, error) { return "", nil })
			_, err := g.WithOutput(t.Context(), out)
			var detail, cause *Error
			if !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidRequest || detail.Operation != "withOutput" ||
				!errors.As(detail.Cause, &cause) || cause.Operation != ops.Prepare.OperationName() {
				t.Fatalf("expected invalid_request at preparation, got %v", err)
			}
		})
	}

	unknown := wasm.WasmExtension{Name: "unavailable", ID: "other"}
	out := NativeOutput(unknown, spi.OutputOperations{}, replyRequest, func(string, []byte) (string, error) { return "", nil })
	_, err := g.WithOutput(t.Context(), out)
	var detail *Error
	if !errors.As(err, &detail) || detail.Code != ErrorCodeContractMismatch {
		t.Fatalf("expected unavailable extension before operation validation, got %v", err)
	}

	got, err := parserFor(t, g, textProjection()).Parse(t.Context(), "x")
	if err != nil || got != "ok" {
		t.Fatalf("valid output after invalid operations: %q, %v", got, err)
	}
}

func TestCloseDetachesPlanWhileHostStepsFinish(t *testing.T) {
	g := replyGrammar(t, replyFrame(nil, nil, `["ok"]`))
	var parser *Parser[string]
	closeSelf := textProjection().Map(func(text string) (string, error) {
		return text, parser.Close()
	})
	parser = parserFor(t, g, closeSelf.Map(func(text string) (string, error) {
		return text + "!", nil
	}))

	if got, err := parser.Parse(t.Context(), "source"); err != nil || got != "ok!" {
		t.Fatalf("in-flight parse: %q, %v", got, err)
	}

	if parser.plan.Load() != nil {
		t.Fatal("closed parser retained its plan")
	}

	if err := parser.Close(); err != nil {
		t.Fatal(err)
	}

	got, err := parser.ParseInline(t.Context(), "again")
	var detail *Error
	if got != "" || !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed || detail.Operation != "parseInline" {
		t.Fatalf("parse after close: %q, %v", got, err)
	}
}

func TestGrammarShutdownDetachesParserBeforeExplicitClose(t *testing.T) {
	g := replyGrammar(t, nil)
	parser := parserFor(t, g, textProjection())
	if err := g.Close(); err != nil {
		t.Fatal(err)
	}

	if parser.plan.Load() != nil {
		t.Fatal("parser retained the closed grammar")
	}

	if err := parser.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestOwnerCloseDetachesOnlyItsDescendants(t *testing.T) {
	g := replyGrammar(t, nil)
	rt := g.session.Load().owner
	parser := parserFor(t, g, AST())
	host, err := rt.Prepare(t.Context(), AST())
	if err != nil {
		t.Fatal(err)
	}

	native, err := rt.Prepare(t.Context(), textProjection())
	if err != nil {
		t.Fatal(err)
	}

	if err := g.Close(); err != nil {
		t.Fatal(err)
	}

	if g.session.Load() != nil || parser.plan.Load() != nil || host.plan.Load() == nil || native.plan.Load() == nil {
		t.Fatal("grammar shutdown must affect only its parsers")
	}

	if err := rt.Close(); err != nil {
		t.Fatal(err)
	}

	if rt.codec.Load() != nil || host.plan.Load() != nil || native.plan.Load() != nil {
		t.Fatal("runtime shutdown retained processor callbacks")
	}

	for _, closeChild := range []func() error{parser.Close, host.Close, native.Close} {
		if err := closeChild(); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCopiedHandlesShareShutdown(t *testing.T) {
	g := replyGrammar(t, nil)
	parser := parserFor(t, g, textProjection())
	grammarCopy, parserCopy := *g, *parser
	if err := parserCopy.Close(); err != nil {
		t.Fatal(err)
	}

	if parser.plan.Load() != nil || g.session.Load() == nil {
		t.Fatal("parser close must detach all aliases and preserve the grammar")
	}

	sibling := parserFor(t, g, AST())
	if err := grammarCopy.Close(); err != nil {
		t.Fatal(err)
	}

	if g.session.Load() != nil || sibling.plan.Load() != nil {
		t.Fatal("grammar close must detach all aliases and descendants")
	}
}

func TestRuntimeCloseDuringHostStepKeepsCurrentEvaluation(t *testing.T) {
	g := replyGrammar(t, replyFrame(nil, nil, `["ok"]`))
	rt := g.session.Load().owner
	sibling := parserFor(t, g, AST())
	out := textProjection().Map(func(value string) (string, error) {
		return value, rt.Close()
	})
	parser := parserFor(t, g, out.Map(func(value string) (string, error) {
		return value + "!", nil
	}))

	if got, err := parser.Parse(t.Context(), "source"); err != nil || got != "ok!" {
		t.Fatalf("in-flight parse: %q, %v", got, err)
	}

	if g.session.Load() != nil || rt.codec.Load() != nil || parser.plan.Load() != nil || sibling.plan.Load() != nil {
		t.Fatal("runtime shutdown retained parser callbacks")
	}

	var detail *Error
	if _, err := parser.Parse(t.Context(), "again"); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed || detail.Operation != "parse" {
		t.Fatalf("parse after runtime shutdown: %v", err)
	}
}

func TestProjectionReplySections(t *testing.T) {
	for _, withAST := range []bool{false, true} {
		var frame []byte
		var document Document
		output := Combine(textProjection(), textProjection(), func(a, b string) (string, error) { return a + b, nil })
		if withAST {
			frame = emptyFrame()
			output = Combine(output, AST(), func(text string, doc Document) (string, error) { document = doc; return text, nil })
		}

		g := replyGrammar(t, replyFrame(frame, nil, `["a","b"]`))
		text, err := parserFor(t, g, output).Parse(t.Context(), "日")
		if err != nil {
			t.Fatal(err)
		}

		if text != "ab" || (document != nil) != withAST || withAST && document.Source() != "日" {
			t.Fatalf("ast=%t: projections=%q, %v", withAST, text, document)
		}
	}
}

func TestSyntaxReplyWithAndWithoutProjections(t *testing.T) {
	syntax := []byte{1, 1, 0, 3, 0, 0}
	for _, results := range []string{"", `["text"]`} {
		g := replyGrammar(t, replyFrame(singleNodeFrame(), syntax, results))
		g.session.Load().payloads = func(string) Payload { return &replyPayload{} }

		out := AST().WithSyntax()
		if results != "" {
			out = Combine(out, textProjection(), func(doc SyntaxDocument, text string) (SyntaxDocument, error) {
				if text != "text" {
					t.Fatalf("missing projection: %s", text)
				}
				return doc, nil
			})
		}

		document, err := parserFor(t, g, out).Parse(t.Context(), "日")
		if err != nil {
			t.Fatal(err)
		}

		node, _ := document.NodeAt(0)
		record, ok := document.SyntaxFor(node)
		if !ok || len(record.Content) != 1 || record.Content[0] != (SyntaxSpan{End: 3}) {
			t.Fatalf("missing syntax: %+v", record)
		}

		encoded, err := g.session.Load().layout.Encode(document)
		want := singleNodeFrame()
		want.SetSource(3)
		if err != nil || encoded != string(want)+"日" {
			t.Fatalf("forwarded frame contains response data: %x, %v", encoded, err)
		}
	}
}

func TestEmptyProjectionResultsAreDistinctFromSyntaxOnly(t *testing.T) {
	parser := replyGrammar(t, nil)
	doc, syntax := emptyFrame(), []byte{0}
	syntaxOnly := replyFrame(doc, syntax, "")

	reply, err := readParseReply(parser.session.Load().layout, syntaxOnly, "", documentWithSyntax, nil)
	if err != nil || reply.parts != nil {
		t.Fatalf("syntax-only reply: %v, %v", reply.parts, err)
	}

	if _, err := readParseReply(parser.session.Load().layout, replyFrame(doc, syntax, "[]"), "", documentWithSyntax, nil); err == nil {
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
			return readParseReply(parser.session.Load().layout, frame, "", tc.output, new(0))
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
	parser := replyGrammar(t, nil)
	read := func(raw []byte) error {
		_, err := readParseReply(parser.session.Load().layout, raw, "日", documentWithSyntax, new(1))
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

	if _, err := readParseReply(parser.session.Load().layout, frame, "月", documentWithSyntax, new(1)); err == nil {
		t.Fatal("accepted another document's source")
	}
}

func TestParseErrorsStillUseJSON(t *testing.T) {
	parser := replyGrammar(t, []byte(`{"error":{"code":"invalid_rule_output","message":"bad output","nodePath":[0,1],"path":"$.children[0].children[1]","phase":"inline","rule":"custom"}}`))
	_, docErr := parserFor(t, parser, AST()).Parse(t.Context(), "")
	_, syntaxErr := parserFor(t, parser, AST().WithSyntax()).ParseInline(t.Context(), "")
	_, projectionErr := parserFor(t, parser, textProjection()).Parse(t.Context(), "")

	for _, tc := range []struct {
		err       error
		operation string
		internal  string
	}{
		{docErr, "parse", ""},
		{syntaxErr, "parseInline", operationParseWithSyntax.OperationName()},
		{projectionErr, "parse", replyOps.Parse.OperationName()},
	} {
		var detail, cause *Error
		if !errors.As(tc.err, &detail) || detail.Code != ErrorCodeInvalidRuleOutput || detail.Operation != tc.operation ||
			detail.Message != "bad output" || detail.Phase != "inline" || detail.Rule != "custom" ||
			detail.Path != "$.children[0].children[1]" || !slices.Equal(detail.NodePath, []uint32{0, 1}) {
			t.Errorf("expected recoverable JSON diagnostic: %#v", detail)
		} else if tc.internal != "" && (!errors.As(detail.Cause, &cause) || cause.Operation != tc.internal) {
			t.Errorf("expected %s in the cause: %#v", tc.internal, cause)
		}
	}
}

func TestHostPayloadFailureDoesNotCloseParser(t *testing.T) {
	parser := replyGrammar(t, singleNodeFrame())
	var detail *Error
	if _, err := parserFor(t, parser, AST()).Parse(t.Context(), ""); !errors.As(err, &detail) || detail.Code != ErrorCodeInvalidDocument ||
		detail.Operation != "parse" || detail.Path == "" || !slices.Equal(detail.NodePath, []uint32{0}) {
		t.Fatalf("missing payload factory: %v", err)
	}

	parser.session.Load().payloads = func(string) Payload { return &replyPayload{} }
	if _, err := parserFor(t, parser, AST()).Parse(t.Context(), ""); err != nil {
		t.Fatalf("parse after host failure: %v", err)
	}
}

func TestCanceledPayloadBindingDoesNotPublishDocument(t *testing.T) {
	parser := replyGrammar(t, singleNodeFrame())
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	parser.session.Load().payloads = func(string) Payload {
		cancel()
		return &replyPayload{}
	}

	doc, err := parserFor(t, parser, AST()).Parse(ctx, "")
	var detail *Error
	if doc != nil || !errors.Is(err, context.Canceled) || !errors.As(err, &detail) || detail.Code != ErrorCodeCanceled {
		t.Fatalf("canceled binding: document=%v err=%v", doc, err)
	}

	if _, err := parserFor(t, parser, AST()).Parse(t.Context(), ""); err != nil {
		t.Fatalf("parse after canceled binding: %v", err)
	}
}

func TestMalformedFrameDoesNotInvokePayloadFactory(t *testing.T) {
	parser := replyGrammar(t, replyFrame(singleNodeFrame(), []byte{0, 1}, ""))
	parser.session.Load().payloads = func(string) Payload {
		t.Fatal("malformed syntax reached the payload factory")
		return nil
	}

	var detail *Error
	if _, err := parserFor(t, parser, AST().WithSyntax()).Parse(t.Context(), ""); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError {
		t.Fatalf("malformed syntax: %v", err)
	}
}

func TestUnexpectedProcessorDocumentClosesOnlyThatSession(t *testing.T) {
	ctx := t.Context()
	g := replyGrammar(t, replyFrame(emptyFrame(), nil, `["ok"]`))
	runtime := g.session.Load().owner
	output := Combine(textProjection(), AST(), func(_ string, doc Document) (Document, error) { return doc, nil })
	parser := parserFor(t, g, output)
	doc, err := parser.Parse(ctx, "source")
	if err != nil {
		t.Fatal(err)
	}

	processor, err := runtime.Prepare(ctx, output)
	if err != nil {
		t.Fatal(err)
	}

	defer processor.Close()

	for _, expected := range []ErrorCode{ErrorCodeTransportError, ErrorCodeDisposed} {
		var detail *Error
		if got, err := processor.Process(ctx, doc); got != nil || !errors.As(err, &detail) || detail.Code != expected || detail.Operation != "process" {
			t.Fatalf("expected %s processing an unexpected document, got %v, %v", expected, got, err)
		}
	}

	if processor.plan.Load() != nil {
		t.Fatal("permanently failed processor retained its plan")
	}

	if got, err := parser.Parse(ctx, "again"); err != nil || got.Source() != "again" {
		t.Fatalf("parser affected by processor failure: %v", err)
	}
}

func TestProjectionDecoderCanReenterAfterFailure(t *testing.T) {
	for _, operation := range []string{"parse", "process"} {
		t.Run(operation, func(t *testing.T) {
			g := replyGrammar(t, replyFrame(nil, nil, "[3]"))
			var run func(context.Context) (string, error)
			var calls int

			out := NativeOutput(wasm.WasmExtension{Name: "test", ID: "test"}, spi.OutputOperations{Parser: replyOps, Processor: processOps}, replyRequest,
				func(source string, raw []byte) (string, error) {
					calls++

					switch calls {
					case 1:
						// A valid projection can still fail the caller's type check.
						return decodeJSON[string](raw)
					case 2:
						ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
						defer cancel()

						nested, err := run(ctx)
						return nested + ":" + string(raw), err
					default:
						return source + ":" + string(raw), nil
					}
				})

			if operation == "parse" {
				parser := parserFor(t, g, out)
				defer parser.Close()

				run = func(ctx context.Context) (string, error) { return parser.Parse(ctx, "source") }
			} else {
				runtime := g.session.Load().owner
				processor, err := runtime.Prepare(t.Context(), out)
				if err != nil {
					t.Fatal(err)
				}

				defer processor.Close()

				frame, err := readDocument(g.session.Load().layout, emptyFrame(), "source")
				if err != nil {
					t.Fatal(err)
				}

				doc, err := frame.Bind(g.session.Load().payloads)
				if err != nil {
					t.Fatal(err)
				}

				run = func(ctx context.Context) (string, error) { return processor.Process(ctx, doc) }
			}

			var detail *Error
			if _, err := run(t.Context()); !errors.As(err, &detail) || detail.Operation != operation || detail.Code != ErrorCodeTransportError {
				t.Fatalf("decoder failure: %v", err)
			}

			if got, err := run(t.Context()); err != nil || got != "source:3:3" {
				t.Fatalf("reentrant call after decoder failure: %q, %v", got, err)
			}
		})
	}
}

func TestMalformedReplyClosesParser(t *testing.T) {
	ctx := t.Context()
	broken := emptyFrame()
	broken.SetCount(1)
	projection := textProjection().Map(func(text string) (string, error) {
		t.Fatal("malformed reply reached host transformation")
		return text, nil
	})
	parseSyntax := func(g *CompiledGrammar) error {
		_, err := parserFor(t, g, AST().WithSyntax()).ParseInline(ctx, "")
		return err
	}
	native := func(g *CompiledGrammar) error { _, err := parserFor(t, g, projection).Parse(ctx, ""); return err }
	mixed := func(g *CompiledGrammar) error {
		output := Combine(projection, AST(), func(s string, _ Document) (string, error) { return s, nil })
		_, err := parserFor(t, g, output).ParseInline(ctx, "")
		return err
	}

	for _, tc := range []struct {
		name  string
		reply []byte
		call  func(*CompiledGrammar) error
	}{
		{"truncated document", broken, func(p *CompiledGrammar) error { _, err := parserFor(t, p, AST()).Parse(ctx, ""); return err }},
		{"wrapped document", replyFrame(emptyFrame(), nil, ""), func(p *CompiledGrammar) error { _, err := parserFor(t, p, AST()).Parse(ctx, ""); return err }},
		{"bare syntax document", emptyFrame(), parseSyntax},
		{"invalid syntax", replyFrame(emptyFrame(), []byte{1}, ""), parseSyntax},
		{"missing limit", []byte(`{"error":{"code":"resource_limit","message":"too large","resource":"nodes"}}`), parseSyntax},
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
			parser := replyGrammar(t, tc.reply)
			sibling := parserFor(t, parser, AST())
			var detail *Error
			if err := tc.call(parser); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError {
				t.Fatalf("malformed reply: %v", err)
			}
			if _, err := sibling.Parse(ctx, ""); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
				t.Fatalf("parser reused after malformed reply: %v", err)
			}
		})
	}
}

func TestCancellationDuringMap(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		grammar := replyGrammar(t, emptyFrame())
		for expected, code := range map[error]ErrorCode{context.Canceled: ErrorCodeCanceled, context.DeadlineExceeded: ErrorCodeDeadlineExceeded} {
			for _, last := range []bool{true, false} {
				ctx, cancel := context.WithTimeout(t.Context(), time.Second)
				interrupt := AST().Map(func(Document) (int, error) {
					if expected == context.Canceled {
						cancel()
					} else {
						<-ctx.Done()
					}

					return 1, nil
				})
				if !last {
					interrupt = interrupt.Map(func(int) (int, error) { t.Fatal("ran after cancellation"); return 0, nil })
				}

				count, err := parserFor(t, grammar, interrupt).Parse(ctx, "")
				cancel()
				var detail *Error
				if !errors.Is(err, expected) || !errors.As(err, &detail) || detail.Code != code || detail.Operation != operationParse.OperationName() || count != 0 {
					t.Errorf("cancellation %v (last=%t): count=%d err=%v", expected, last, count, err)
				}
			}
		}
	})
}

func TestMapFailureIsLocalToOneParse(t *testing.T) {
	failure := errors.New("caller error")
	attempts := 0
	parser := parserFor(t, replyGrammar(t, emptyFrame()), AST().Map(func(Document) (int, error) {
		attempts++
		if attempts == 1 {
			return 42, failure
		}

		return attempts, nil
	}))

	if result, err := parser.Parse(t.Context(), ""); err != failure || result != 0 {
		t.Fatalf("changed callback error or result: %v, %d", err, result)
	}

	if result, err := parser.Parse(t.Context(), ""); err != nil || result != 2 {
		t.Fatalf("parse after callback failure: %v, %d", err, result)
	}
}
