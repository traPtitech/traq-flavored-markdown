package wasm

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"testing"

	"github.com/tetratelabs/wazero/api"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

var testParserOps = ParserOperations{
	Prepare: Operation{Name: "prepareParser", Export: "prepare_parser", Input: "json", Params: []string{"i32"}, Result: "configuration", Configuration: true},
	Parse:   Operation{Name: "parsePrepared", Export: "parse_prepared", Input: "text", Params: []string{"i32", "i32"}, Result: "processing"},
	Drop:    Operation{Name: "dropParser", Export: "drop_parser", Input: "text", Params: []string{"i32"}, Result: "configuration", Configuration: true},
}

const (
	configured = `{"ok":{"contractId":"test"}}`
	cacheMiss  = `{"error":{"code":"not_configured","message":"missing"}}`
	options    = `{"document":"omit","jobs":[]}`
)

func TestProjectionRolesRejectMatchingDescriptorsWithWrongParameterTypes(t *testing.T) {
	ops := testParserOps
	ops.Parse.Params = []string{"i32", "i64"}
	exports := map[string]Signature{}

	for _, op := range []Operation{ops.Prepare, ops.Parse, ops.Drop} {
		exports[op.Export] = Signature{Params: op.Params, Results: []string{"i32"}}
	}

	if err := ops.validate(exports); err == nil {
		t.Fatal("expected the host to require two i32 parameters for parsing")
	}
}

type parserCall struct {
	export string
	id     uint32
	mode   uint32
	input  string
}

// The test module forwards the actual ABI arguments and input length to a
// host function so tests can script evictions and traps without the Rust build.
func preparedGrammar(t *testing.T, respond func(parserCall) string) *Instance {
	t.Helper()
	module := []byte{0, 97, 115, 109, 1, 0, 0, 0}
	section := func(id byte, data []byte) {
		module = binary.AppendUvarint(append(module, id), uint64(len(data)))
		module = append(module, data...)
	}

	section(1, []byte{4,
		0x60, 0, 1, 0x7f,
		0x60, 1, 0x7f, 1, 0x7f,
		0x60, 2, 0x7f, 0x7f, 1, 0x7f,
		0x60, 4, 0x7f, 0x7f, 0x7f, 0x7f, 1, 0x7f,
	})
	section(2, []byte{1, 4, 't', 'e', 's', 't', 4, 'c', 'a', 'l', 'l', 0, 3})
	section(3, []byte{6, 1, 0, 0, 1, 2, 1})
	section(5, []byte{1, 0, 1})
	section(6, []byte{1, 0x7f, 1, 0x41, 0, 0x0b})
	exports := []byte{7, 6, 'm', 'e', 'm', 'o', 'r', 'y', 2, 0}
	operations := []string{"configure", "prepare_parser", "parse_prepared", "drop_parser"}

	for index, name := range append([]string{"input_ptr", "output_ptr"}, operations...) {
		exports = append(exports, byte(len(name)))
		exports = append(exports, name...)
		exports = append(exports, 0, byte(index+1))
	}

	section(7, exports)
	code := []byte{6}

	for _, body := range [][]byte{
		{0, 0x20, 0, 0x24, 0, 0x41, 0x80, 8, 0x0b},             // input_ptr: save length and return 1024
		{0, 0x41, 0, 0x0b},                                     // output_ptr
		{0, 0x41, 0, 0x41, 0, 0x41, 0, 0x23, 0, 0x10, 0, 0x0b}, // call(configure, 0, 0, len)
		{0, 0x41, 1, 0x20, 0, 0x41, 0, 0x23, 0, 0x10, 0, 0x0b}, // call(prepare, id, 0, len)
		{0, 0x41, 2, 0x20, 0, 0x20, 1, 0x23, 0, 0x10, 0, 0x0b}, // call(parse, id, mode, len)
		{0, 0x41, 3, 0x20, 0, 0x41, 0, 0x23, 0, 0x10, 0, 0x0b}, // call(drop, id, 0, len)
	} {
		code = append(code, byte(len(body)))
		code = append(code, body...)
	}

	section(10, code)
	artifact := transportArtifact()
	delete(artifact.Exports, "parse")

	for _, op := range []Operation{testParserOps.Prepare, testParserOps.Parse, testParserOps.Drop} {
		artifact.Exports[op.Export] = Signature{Params: op.Params, Results: []string{"i32"}}
	}

	artifact.DecodeError = func(raw json.RawMessage) (*Error, error) {
		var detail Error
		return &detail, json.Unmarshal(raw, &detail)
	}

	rt, err := NewRuntime(t.Context(), module, artifact)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { rt.Close() })

	call := func(_ context.Context, m api.Module, op, id, mode, size uint32) uint32 {
		input, _ := m.Memory().Read(1024, size)
		reply := respond(parserCall{operations[op], id, mode, string(input)})
		m.Memory().Write(0, []byte(reply))
		return uint32(len(reply))
	}

	host := rt.runtime.NewHostModuleBuilder("test").NewFunctionBuilder().WithFunc(call).Export("call")
	if _, err := host.Instantiate(t.Context()); err != nil {
		t.Fatal(err)
	}

	grammar, err := rt.NewInstance(t.Context(), Operation{Export: "configure", Configuration: true}, "grammar")
	if err != nil {
		t.Fatal(err)
	}

	return grammar
}

func projectionReply() string {
	header := make(contract.Reply, contract.ReplySize)
	header.SetMagic(contract.ReplyMagic)
	header.SetResults(2)
	return string(header) + "[]"
}

func readPreparedReply(raw []byte) (string, error) {
	return string(raw[contract.ReplySize:]), nil
}

func TestPreparedParsersShareGrammarAndRestoreEvictedPlans(t *testing.T) {
	var calls []parserCall
	var cached uint32
	grammar := preparedGrammar(t, func(call parserCall) string {
		calls = append(calls, call)

		switch call.export {
		case "prepare_parser":
			cached = call.id
		case "parse_prepared":
			if call.id != cached {
				return cacheMiss
			}

			return projectionReply()
		}

		return configured
	})

	ctx := t.Context()
	first, err := grammar.PrepareParser(ctx, testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	const other = `{"document":"withSyntax","jobs":[]}`
	second, err := grammar.PrepareParser(ctx, testParserOps, other)
	if err != nil {
		t.Fatal(err)
	}

	if result, err := ParsePrepared(ctx, first, "日", 1, readPreparedReply); err != nil || result != "[]" {
		t.Fatalf("restored result: %q, %v", result, err)
	}

	for range 2 {
		if err := first.Close(); err != nil {
			t.Fatal(err)
		}
	}

	var detail *Error
	if _, err := ParsePrepared(ctx, first, "", 0, readPreparedReply); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
		t.Fatalf("closed parser: %v", err)
	}

	if _, err := grammar.PrepareParser(ctx, testParserOps, options); err != nil {
		t.Fatal(err)
	}

	if err := grammar.Close(); err != nil {
		t.Fatal(err)
	}

	if _, err := ParsePrepared(ctx, second, "", 0, readPreparedReply); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
		t.Fatalf("closed grammar: %v", err)
	}

	if err := second.Close(); err != nil {
		t.Fatal(err)
	}

	expected := []parserCall{
		{"configure", 0, 0, "grammar"},
		{"prepare_parser", 1, 0, options},
		{"prepare_parser", 2, 0, other},
		{"parse_prepared", 1, 1, "日"},
		{"prepare_parser", 1, 0, options},
		{"parse_prepared", 1, 1, "日"},
		{"drop_parser", 1, 0, ""},
		{"prepare_parser", 3, 0, options},
	}
	if !slices.Equal(calls, expected) {
		t.Fatalf("calls: %+v", calls)
	}
}

func TestPreparedParserRecoversAfterTrap(t *testing.T) {
	var grammarCount, prepareCount, parseCount, dropCount int
	grammar := preparedGrammar(t, func(call parserCall) string {
		switch call.export {
		case "configure":
			grammarCount++
		case "prepare_parser":
			prepareCount++
		case "parse_prepared":
			parseCount++

			switch parseCount {
			case 1:
				panic("Wasm trap")
			case 2:
				return cacheMiss
			}

			return projectionReply()
		case "drop_parser":
			dropCount++
		}

		return configured
	})

	parser, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	sibling, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	var detail *Error
	if _, err := ParsePrepared(t.Context(), parser, "bad", 0, readPreparedReply); !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError || detail.Operation != "parsePrepared" {
		t.Fatalf("trap: %v", err)
	}

	if err := sibling.Close(); err != nil || grammarCount != 1 || dropCount != 0 {
		t.Fatalf("closing a lost plan restarted the module: %v", err)
	}

	if _, err := ParsePrepared(t.Context(), parser, "next", 0, readPreparedReply); err != nil {
		t.Fatal(err)
	}

	if grammarCount != 2 || prepareCount != 3 || parseCount != 3 {
		t.Fatalf("after trap: grammar=%d prepare=%d parse=%d", grammarCount, prepareCount, parseCount)
	}
}

func TestPreparedParserSerializesValidationAndClose(t *testing.T) {
	grammar := preparedGrammar(t, func(call parserCall) string {
		switch call.export {
		case "parse_prepared":
			return projectionReply()
		case "drop_parser":
			t.Error("drop reached a grammar with a malformed reply")
		}

		return configured
	})

	parser, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	sibling, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	validating := make(chan struct{})
	release := make(chan struct{})
	parsed := make(chan error, 1)
	closed := make(chan error, 1)
	malformed := errors.New("malformed reply")

	go func() {
		value, err := ParsePrepared(t.Context(), parser, "", 0, func([]byte) (int, error) {
			close(validating)
			<-release
			return 42, malformed
		})
		if value != 0 {
			t.Errorf("published invalid result: %d", value)
		}

		parsed <- err
	}()

	<-validating
	go func() { closed <- parser.Close() }()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	_, waitErr := ParsePrepared(ctx, sibling, "", 0, readPreparedReply)
	close(release)

	if !errors.Is(waitErr, context.Canceled) {
		t.Errorf("canceled sibling: %v", waitErr)
	}

	var detail *Error
	if err := <-parsed; !errors.Is(err, malformed) || !errors.As(err, &detail) || detail.Code != ErrorCodeTransportError {
		t.Errorf("malformed reply: %v", err)
	}

	if err := <-closed; err != nil {
		t.Errorf("close after malformed response: %v", err)
	}

	if _, err := ParsePrepared(t.Context(), sibling, "", 0, readPreparedReply); !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
		t.Errorf("sibling survived malformed reply: %v", err)
	}
}

func TestPreparedParserRetriesOnlyOneCacheMiss(t *testing.T) {
	var parses int
	grammar := preparedGrammar(t, func(call parserCall) string {
		if call.export == "parse_prepared" {
			parses++
			if parses > 2 {
				return `{"error":{"code":"invalid_request","message":"bad request"}}`
			}

			return cacheMiss
		}

		return configured
	})

	parser, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	if err != nil {
		t.Fatal(err)
	}

	var detail *Error
	for _, code := range []ErrorCode{"not_configured", "invalid_request"} {
		result, err := ParsePrepared(t.Context(), parser, "x", 0, readPreparedReply)
		if result != "" || !errors.As(err, &detail) || detail.Code != code {
			t.Fatalf("expected %s: result %q, error %v", code, result, err)
		}
	}

	if parses != 3 {
		t.Fatalf("unexpected retries: %d", parses)
	}
}

func TestPreparedParserIDLimit(t *testing.T) {
	var ids []uint32
	grammar := preparedGrammar(t, func(call parserCall) string {
		if call.export == "prepare_parser" {
			ids = append(ids, call.id)
		}

		return configured
	})
	grammar.lastParserID = math.MaxInt32 - 1

	if _, err := grammar.PrepareParser(t.Context(), testParserOps, options); err != nil {
		t.Fatal(err)
	}

	_, err := grammar.PrepareParser(t.Context(), testParserOps, options)
	var detail *Error
	if !errors.As(err, &detail) || detail.Code != "resource_limit" || !slices.Equal(ids, []uint32{math.MaxInt32}) {
		t.Fatalf("ID limit: %v, %v", ids, err)
	}

	if detail.Resource != "parser_ids" || detail.Limit == nil || *detail.Limit != math.MaxInt32 ||
		detail.Actual == nil || *detail.Actual != math.MaxInt32+1 {
		t.Fatalf("missing parser ID bounds: %#v", detail)
	}
}
