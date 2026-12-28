package markdown

import (
	"context"
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Parsers and processors share the same decoder slots and host computations.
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

func (jobs projections) snapshot(extensions negotiatedExtensions, transfer *documentOutput, operations ...spi.Operation) (string, error) {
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

		request, err := job.request()
		if err != nil {
			return "", err
		}

		requests[i] = request
	}

	var document string
	if transfer != nil {
		document = [...]string{
			noDocument:         "omit",
			documentOnly:       "plain",
			documentWithSyntax: "withSyntax",
		}[*transfer]
	}

	return marshalConfig(struct {
		Document string `json:"document,omitempty"`
		Jobs     []any  `json:"jobs"`
	}{document, requests})
}

// The document section is requested only when the host needs a newly parsed tree.
func (p *preparedOutput[T]) readReply(layout *ast.Layout, raw []byte, source string, transfer documentOutput) (parseReply, error) {
	if len(p.decoders) == 0 {
		if transfer == documentWithSyntax {
			return readParseReply(layout, raw, source, documentWithSyntax, nil)
		}

		frame, err := readDocument(layout, raw, source)
		return parseReply{frame: frame}, err
	}

	return readParseReply(layout, raw, source, transfer, new(len(p.decoders)))
}

// Projection decoders receive owned data and may reenter the same session.
func (p *preparedOutput[T]) decodeProjections(ctx context.Context, source string, reply parseReply, values []any) error {
	for i, decode := range p.decoders {
		if err := ctx.Err(); err != nil {
			return err
		}

		if err := decode(source, reply.parts[i], values); err != nil {
			return err
		}
	}

	return ctx.Err()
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
