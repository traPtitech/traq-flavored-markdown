package markdown

import (
	"context"
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// The plan retains computations and decoder slots, never the consumers' original sessions.
type preparedOutput[T any] struct {
	document documentOutput
	decoders []func(string, []byte, []any) error
	steps    []func(*evaluation) error
	size     int
	result   slot[T]
}

func prepareOutput[T any](source OutputSource[T]) (preparedOutput[T], projections, error) {
	plan := outputPlan{slots: make(map[any]int)}
	result, err := request(source).prepare(&plan)
	if err != nil {
		return preparedOutput[T]{}, nil, err
	}

	prepared := preparedOutput[T]{document: plan.document, size: len(plan.slots), steps: plan.host, result: result}

	for _, job := range plan.native {
		prepared.decoders = append(prepared.decoders, job.decode)
	}

	return prepared, plan.native, nil
}

type projections []projection

func (jobs projections) snapshot(ctx context.Context, owner *wasm.Runtime, extensions negotiatedExtensions, transfer documentOutput, operations ...spi.Operation) (string, error) {
	first := jobs[0]

	for _, operation := range operations {
		if _, err := extensions.exportsFor(first.extension, operation.Export); err != nil {
			return "", err
		}
	}

	requests := make([]any, len(jobs))

	for i, job := range jobs {
		if job.extension.Name != first.extension.Name || job.extension.ID != first.extension.ID || !reflect.DeepEqual(job.operations, first.operations) {
			return "", &Error{Code: ErrorCodeInvalidRequest, Message: "incompatible document projections"}
		}

		if job.session != nil {
			if err := job.session.CheckOwner(ctx, owner); err != nil {
				return "", err
			}
		}

		request, err := job.request()
		if err != nil {
			return "", err
		}

		requests[i] = request
	}

	return marshalConfig(struct {
		AST    bool  `json:"ast"`
		Syntax bool  `json:"syntax"`
		Jobs   []any `json:"jobs"`
	}{transfer != noDocument, transfer == documentWithSyntax, requests})
}

// The document section is requested only when the host needs a newly parsed tree.
func (p *preparedOutput[T]) decode(layout *ast.Layout, raw []byte, source string, transfer documentOutput, values []any) (parseReply, error) {
	if len(p.decoders) == 0 {
		if transfer == documentWithSyntax {
			return readParseReply(layout, raw, source, documentWithSyntax, nil)
		}

		frame, err := readDocument(layout, raw, source)
		return parseReply{frame: frame}, err
	}

	reply, err := readParseReply(layout, raw, source, transfer, new(len(p.decoders)))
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

// Host steps may close and reenter the owner. All session locks have been released.
func (p *preparedOutput[T]) evaluate(ctx context.Context, operation string, call *evaluation) (T, error) {
	var zero T

	for _, step := range p.steps {
		if err := ctx.Err(); err != nil {
			return zero, wasm.WithOperation(err, operation)
		}

		if err := step(call); err != nil {
			return zero, err
		}
	}

	if err := ctx.Err(); err != nil {
		return zero, wasm.WithOperation(err, operation)
	}

	return p.result.read(call.values), nil
}
