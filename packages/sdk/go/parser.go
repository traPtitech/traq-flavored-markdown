package markdown

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// Parser owns one output plan and shares its grammar with sibling parsers.
type Parser[T any] struct {
	plan *wasm.Handle[parsePlan[T]]
}

// Each call keeps the plan it started with, even when a host callback closes the parser.
type parsePlan[T any] struct {
	grammar *grammarSession
	native  *wasm.PreparedParser
	preparedOutput[T]
}

// WithOutput prepares the native configuration and orders host computations once.
func (g *CompiledGrammar) WithOutput[T any](ctx context.Context, source OutputSource[T]) (parser *Parser[T], err error) {
	defer func() { err = wasm.WithOperation(err, "withOutput") }()

	var session *grammarSession
	if g != nil {
		session = g.session.Load()
	}

	if session == nil {
		return nil, &Error{Code: ErrorCodeDisposed, Message: "grammar is closed"}
	}

	output, jobs, err := prepareOutput(source)
	if err != nil {
		return nil, err
	}

	prepared := &parsePlan[T]{grammar: session, preparedOutput: output}
	if len(jobs) == 0 {
		op := operationParse
		if output.document == documentWithSyntax {
			op = operationParseWithSyntax
		}

		prepared.native, err = session.instance.DocumentParser(ctx, op)
	} else {
		prepared.native, err = session.prepareNative(ctx, jobs, output.document)
	}

	if err != nil {
		return nil, err
	}

	handle, err := wasm.Bind(&session.instance.Scope, prepared)
	if err != nil {
		return nil, err
	}

	return &Parser[T]{plan: handle}, nil
}

func (g *grammarSession) prepareNative(ctx context.Context, jobs projections, transfer documentOutput) (prepared *wasm.PreparedParser, err error) {
	ops := jobs[0].operations.Parser
	defer func() { err = wasm.WithOperation(err, ops.Prepare.OperationName()) }()

	snapshot, err := jobs.snapshot(g.owner.extensions, &transfer, ops.Prepare, ops.Parse, ops.Drop)
	if err != nil {
		return nil, err
	}

	return g.instance.PrepareParser(ctx, ops, snapshot)
}

// Close releases only this parser's output plan.
func (p *Parser[T]) Close() error {
	if p == nil {
		return nil
	}

	plan := p.plan.Take()
	if plan == nil {
		return nil
	}

	return plan.native.Close()
}

func (p *Parser[T]) active() *parsePlan[T] {
	if p == nil {
		return nil
	}

	return p.plan.Load()
}

// Parse returns an owned result that survives Close.
func (p *Parser[T]) Parse(ctx context.Context, source string) (T, error) {
	return p.active().parse(ctx, source, parseDocumentMode)
}

// ParseInline applies the output plan to an inline fragment.
func (p *Parser[T]) ParseInline(ctx context.Context, source string) (T, error) {
	return p.active().parse(ctx, source, parseInlineMode)
}

func (p *parsePlan[T]) parse(ctx context.Context, source string, mode uint64) (T, error) {
	var zero T
	operation := "parse"
	if mode == parseInlineMode {
		operation = "parseInline"
	}

	if p == nil {
		return zero, &Error{Code: ErrorCodeDisposed, Operation: operation, Message: "parser is closed"}
	}

	reply, err := wasm.ParsePrepared(ctx, p.native, source, mode, func(raw []byte) (parseReply, error) {
		return p.readReply(p.grammar.layout, raw, source, p.document)
	})
	if err != nil {
		return zero, wasm.WithOperation(err, operation)
	}

	call := evaluation{values: make([]any, p.size)}
	if err := p.decodeProjections(ctx, source, reply, call.values); err != nil {
		return zero, wasm.WithOperation(err, operation)
	}

	if reply.frame != nil {
		document, err := reply.frame.Bind(p.grammar.payloads)
		if err != nil {
			return zero, wasm.WithOperation(wasm.DocumentError(err), operation)
		}

		call.document = document
		if p.document == documentWithSyntax {
			call.document = &syntaxDocument{Document: document, syntax: reply.syntax}
		}
	}

	return p.evaluate(ctx, operation, &call)
}
