package markdown

import (
	"context"
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// Each slot keeps its writer's type until its last reader. Boxing keeps a nil interface of type T readable.
type slot[T any] int
type value[T any] struct{ result T }

func (s slot[T]) read(values []any) T { return values[s].(value[T]).result }

type evaluation struct {
	document Document
	values   []any
}

func host[T any](plan *outputPlan, compute func(*evaluation) (T, error)) slot[T] {
	index := slot[T](plan.hostSlot())
	plan.host = append(plan.host, func(call *evaluation) error {
		result, err := compute(call)
		if err != nil {
			return err
		}

		call.values[index] = value[T]{result}
		return nil
	})

	return index
}

type step interface {
	inputs() []step
	emit(*outputPlan) int
}

type allocation struct {
	readers int
	index   int
}

type outputPlan struct {
	slots     map[step]*allocation
	available []int
	size      int
	document  documentOutput
	native    []projection
	host      []func(*evaluation) error
}

// Visit inputs left to right. A shared definition contributes its own inputs only once.
func (p *outputPlan) schedule(root step) []step {
	var order []step
	pending := []step{root}

visit:
	for len(pending) > 0 {
		current := pending[len(pending)-1]
		for _, input := range current.inputs() {
			if p.slots[input] == nil {
				pending = append(pending, input)
				continue visit
			}
		}

		pending = pending[:len(pending)-1]
		for _, input := range current.inputs() {
			p.slots[input].readers++
		}

		p.slots[current] = &allocation{}
		order = append(order, current)
	}

	return order
}

func (p *outputPlan) input[T any](output Output[T]) slot[T] {
	entry := p.slots[output.definition]
	entry.readers--
	if entry.readers == 0 {
		p.available = append(p.available, entry.index)
	}

	return slot[T](entry.index)
}

// All native decoders run before the first host step, so only host writes can reuse slots.
func (p *outputPlan) hostSlot() int {
	if len(p.available) == 0 {
		return p.newSlot()
	}

	last := len(p.available) - 1
	index := p.available[last]
	p.available = p.available[:last]
	return index
}

func (p *outputPlan) newSlot() int {
	index := p.size
	p.size++
	return index
}

// Parsers and processors share the same decoder slots and host computations.
type preparedOutput[T any] struct {
	document documentOutput
	decoders []func(string, []byte, []any) error
	steps    []func(*evaluation) error
	size     int
	result   slot[T]
}

func prepareOutput[T any](source OutputSource[T]) (preparedOutput[T], projections, error) {
	root := request(source).definition
	if root == nil {
		return preparedOutput[T]{}, nil, &Error{Code: ErrorCodeInvalidRequest, Message: "an output is required"}
	}

	plan := outputPlan{slots: make(map[step]*allocation)}
	for _, node := range plan.schedule(root) {
		plan.slots[node].index = node.emit(&plan)
	}

	prepared := preparedOutput[T]{
		document: plan.document,
		size:     plan.size,
		steps:    plan.host,
		result:   slot[T](plan.slots[root].index),
	}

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
		document = documentModes[*transfer]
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
