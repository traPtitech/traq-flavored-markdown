package markdown

import (
	"context"
	"reflect"
	"sync/atomic"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

const (
	parseDocumentMode uint64 = iota
	parseInlineMode
)

// Parser owns one output plan and shares its grammar with sibling parsers.
type Parser[T any] struct {
	plan atomic.Pointer[parsePlan[T]]
}

// Each call keeps the plan it started with, even when a host callback closes the parser.
type parsePlan[T any] struct {
	grammar  *CompiledGrammar
	native   *wasm.PreparedParser
	document documentOutput
	decoders []func(string, []byte, []any) error
	steps    []func(*evaluation) error
	size     int
	result   slot[T]
}

// WithOutput prepares the native configuration and orders host computations once.
func (g *CompiledGrammar) WithOutput[T any](ctx context.Context, source OutputSource[T]) (parser *Parser[T], err error) {
	defer func() { err = wasm.WithOperation(err, "withOutput") }()

	if g == nil || g.instance == nil {
		return nil, &Error{Code: ErrorCodeDisposed, Message: "grammar is closed"}
	}

	plan := outputPlan{slots: make(map[any]int)}
	result, err := request(source).prepare(&plan)
	if err != nil {
		return nil, err
	}

	prepared := &parsePlan[T]{grammar: g, document: plan.document, size: len(plan.slots), steps: plan.host, result: result}
	if len(plan.native) == 0 {
		op := operationParse
		if plan.document == documentWithSyntax {
			op = operationParseWithSyntax
		}

		prepared.native, err = g.instance.DocumentParser(ctx, op)
	} else {
		prepared.native, err = g.prepareNative(ctx, plan)
		if err == nil {
			for _, job := range plan.native {
				prepared.decoders = append(prepared.decoders, job.decode)
			}
		}
	}

	if err != nil {
		return nil, err
	}

	parser = &Parser[T]{}
	parser.plan.Store(prepared)
	return parser, nil
}

func (g *CompiledGrammar) prepareNative(ctx context.Context, plan outputPlan) (prepared *wasm.PreparedParser, err error) {
	first := plan.native[0]
	ops := first.operations
	defer func() { err = wasm.WithOperation(err, ops.Prepare.OperationName()) }()

	for _, op := range []spi.Operation{ops.Prepare, ops.Parse, ops.Drop} {
		if _, err := g.extensions.exportsFor(first.extension, op.Export); err != nil {
			return nil, err
		}
	}

	jobs := make([]any, len(plan.native))

	for i, job := range plan.native {
		if job.extension.Name != first.extension.Name || job.extension.ID != first.extension.ID || !reflect.DeepEqual(job.operations, ops) {
			return nil, &Error{Code: ErrorCodeInvalidRequest, Message: "incompatible document projections"}
		}

		if job.session != nil {
			if err := job.session.CheckOwner(ctx, g.instance); err != nil {
				return nil, err
			}
		}

		jobs[i] = job.request
	}

	snapshot, err := marshalConfig(struct {
		AST    bool  `json:"ast"`
		Syntax bool  `json:"syntax,omitempty"`
		Jobs   []any `json:"jobs"`
	}{plan.document != noDocument, plan.document == documentWithSyntax, jobs})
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

	plan := p.plan.Swap(nil)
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

	call := evaluation{values: make([]any, p.size)}
	reply, err := wasm.ParsePrepared(ctx, p.native, source, mode, func(raw []byte) (parseReply, error) {
		return p.decode(raw, source, call.values)
	})
	if err != nil {
		return zero, wasm.WithOperation(err, operation)
	}

	// Payload factories and user callbacks may close or reenter this grammar.
	if err := ctx.Err(); err != nil {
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

	for _, step := range p.steps {
		if err := ctx.Err(); err != nil {
			return zero, wasm.WithOperation(err, operation)
		}

		if err := step(&call); err != nil {
			return zero, err
		}
	}

	if err := ctx.Err(); err != nil {
		return zero, wasm.WithOperation(err, operation)
	}

	return p.result.read(call.values), nil
}

func (p *parsePlan[T]) decode(raw []byte, source string, values []any) (parseReply, error) {
	if len(p.decoders) == 0 {
		if p.document == documentWithSyntax {
			return p.grammar.readParseReply(raw, source, documentWithSyntax, nil)
		}

		frame, err := p.grammar.readDocument(raw, source)
		return parseReply{frame: frame}, err
	}

	reply, err := p.grammar.readParseReply(raw, source, p.document, new(len(p.decoders)))
	if err != nil {
		return parseReply{}, err
	}

	for i, decode := range p.decoders {
		if err := decode(source, reply.parts[i], values); err != nil {
			return parseReply{}, err
		}
	}

	return reply, nil
}
