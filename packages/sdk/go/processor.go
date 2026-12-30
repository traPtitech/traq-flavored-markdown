package markdown

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// Processor applies a reusable output to existing documents independently of any grammar.
type Processor[T any] struct {
	plan *wasm.Handle[processorPlan[T]]
}

type processorPlan[T any] struct {
	runtime *wasm.Runtime
	*documentCodec
	native    *wasm.Instance
	operation wasm.Operation
	preparedOutput[T]
}

// Prepare opens a dedicated Wasm session only for outputs with native projections.
func (r *Runtime) Prepare[T any](ctx context.Context, source OutputSource[T]) (processor *Processor[T], err error) {
	defer func() { err = wasm.WithOperation(err, "prepare") }()

	if err := r.binding().CheckOpen(ctx); err != nil {
		return nil, err
	}

	output, jobs, err := prepareOutput(source)
	if err != nil {
		return nil, err
	}

	codec, err := r.documentCodec()
	if err != nil {
		return nil, err
	}

	plan := &processorPlan[T]{runtime: r.runtime, documentCodec: codec, preparedOutput: output}
	owner := &r.runtime.Scope

	if len(jobs) > 0 {
		ops := jobs[0].operations.Processor
		snapshot, err := jobs.snapshot(r.extensions, nil, ops.Configure, ops.Process)
		if err != nil {
			return nil, wasm.WithOperation(err, ops.Configure.OperationName())
		}

		plan.native, err = r.runtime.PrepareProcessor(ctx, ops, snapshot)
		if err != nil {
			return nil, wasm.WithOperation(err, ops.Configure.OperationName())
		}

		owner = &plan.native.Scope
		plan.operation = ops.Process
	}

	handle, err := wasm.Bind(owner, plan)
	if err != nil {
		return nil, err
	}

	return &Processor[T]{plan: handle}, nil
}

// Close releases the output plan and its optional Wasm session.
func (p *Processor[T]) Close() error {
	if p == nil {
		return nil
	}

	plan := p.plan.Take()
	if plan == nil {
		return nil
	}

	return plan.native.Close()
}

func (p *Processor[T]) openPlan(ctx context.Context) (*processorPlan[T], error) {
	var plan *processorPlan[T]
	if p != nil {
		plan = p.plan.Load()
	}

	if plan == nil {
		return nil, &Error{Code: ErrorCodeDisposed, Message: "processor is closed"}
	}

	if plan.native != nil {
		return plan, plan.native.CheckOpen(ctx)
	}

	return plan, plan.runtime.CheckOpen(ctx)
}

// Process preserves the input document and its syntax records for host computations.
func (p *Processor[T]) Process(ctx context.Context, document Document) (T, error) {
	var zero T
	plan, err := p.openPlan(ctx)
	if err != nil {
		return zero, wasm.WithOperation(err, "process")
	}

	frame, err := plan.validate(document)
	if err != nil {
		return zero, wasm.WithOperation(err, "process")
	}

	call := evaluation{document: document, values: make([]any, plan.size)}
	if plan.native != nil {
		source := document.Source()
		reply, err := wasm.CallDecoded(ctx, plan.native, plan.operation, frame, func(raw []byte) (parseReply, error) {
			return plan.readReply(plan.layout, raw, source, noDocument)
		})
		if err != nil {
			return zero, wasm.WithOperation(err, "process")
		}

		if err := plan.decodeProjections(ctx, source, reply, call.values); err != nil {
			return zero, wasm.WithOperation(err, "process")
		}
	} else if _, err := p.openPlan(ctx); err != nil {
		// A foreign payload factory can close the owner before the first host step.
		return zero, wasm.WithOperation(err, "process")
	}

	return plan.evaluate(ctx, "process", &call)
}

func (p *processorPlan[T]) validate(document Document) (string, error) {
	// An embedded View can override Source or supply markers for a different tree.
	switch d := document.(type) {
	case *ast.Document:
		if !d.IsValid() {
			return "", &Error{Code: ErrorCodeInvalidDocument, Message: "invalid document"}
		}

		if p.document == documentWithSyntax {
			return "", &Error{Code: ErrorCodeMissingSyntax, Message: "output requires a document with syntax"}
		}
	case *syntaxDocument:
		if d == nil || d.Document == nil {
			return "", &Error{Code: ErrorCodeInvalidDocument, Message: "invalid syntax document"}
		}
	default:
		return "", &Error{Code: ErrorCodeInvalidDocument, Message: "a validated document is required"}
	}

	// Each SDK runtime has a private layout paired with one payload factory.
	if p.layout.Owns(document) {
		if p.native == nil {
			return "", nil
		}
		return p.layout.Encode(document)
	}

	if p.native == nil {
		return "", wasm.DocumentError(p.layout.ValidateFor(document, p.payloads))
	}

	frame, err := p.layout.EncodeFor(document, p.payloads)
	return frame, wasm.DocumentError(err)
}
