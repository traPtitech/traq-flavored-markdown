package wasm

import (
	"context"
	"errors"
	"math"
	"slices"
)

// ParserOperations are the negotiated exports of the output extension.
type ParserOperations struct {
	Prepare Operation
	Parse   Operation
	Drop    Operation
}

// ProcessorOperations configure and evaluate an output on existing documents.
type ProcessorOperations struct {
	Configure Operation
	Process   Operation
}

type operationRole struct {
	op            Operation
	input, result string
	arity         int
}

func (ops ParserOperations) validate(exports map[string]Signature) error {
	// Preparation and release have the same Wasm signature but accept different inputs.
	return validateOperations(exports, []operationRole{
		{ops.Prepare, "json", "configuration", 1},
		{ops.Parse, "text", "processing", 2},
		{ops.Drop, "text", "configuration", 1},
	})
}

func (r *Runtime) PrepareProcessor(ctx context.Context, ops ProcessorOperations, snapshot string) (*Instance, error) {
	if err := validateOperations(r.artifact.Exports, []operationRole{
		{ops.Configure, "json", "configuration", 0},
		{ops.Process, "document", "processing", 0},
	}); err != nil {
		return nil, err
	}

	return r.NewInstance(ctx, ops.Configure, snapshot)
}

func validateOperations(exports map[string]Signature, roles []operationRole) error {
	seen := make(map[string]bool, len(roles))

	for _, role := range roles {
		op := role.op

		if seen[op.Export] || op.Input != role.input || op.Result != role.result || op.Configuration != (role.result == "configuration") {
			return failure("invalid_request", "invalid output operation: "+op.Export)
		}

		seen[op.Export] = true
		signature, ok := exports[op.Export]
		if !ok || len(op.Params) != role.arity || !slices.Equal(op.Params, signature.Params) || !slices.Equal(signature.Results, []string{"i32"}) {
			return failure("invalid_request", "invalid output operation signature: "+op.Export)
		}
	}

	return nil
}

// PreparedParser shares the grammar's execution gate and survives module replacement.
type PreparedParser struct {
	grammar  *Instance
	ops      ParserOperations
	snapshot string
	id       uint32
	closed   bool
}

// DocumentParser shares the grammar gate without allocating a native plan ID.
func (i *Instance) DocumentParser(ctx context.Context, operation Operation) (*PreparedParser, error) {
	if err := i.CheckOpen(ctx); err != nil {
		return nil, WithOperation(err, operation.OperationName())
	}

	return &PreparedParser{grammar: i, ops: ParserOperations{Parse: operation}}, nil
}

func (i *Instance) PrepareParser(ctx context.Context, ops ParserOperations, snapshot string) (parser *PreparedParser, err error) {
	defer func() { err = WithOperation(err, ops.Prepare.OperationName()) }()

	if err := i.lockOpen(ctx); err != nil {
		return nil, err
	}

	defer i.unlock()

	if err := ops.validate(i.runtime.artifact.Exports); err != nil {
		return nil, err
	}

	// IDs outlive individual Wasm modules. Reusing one could alias an evicted plan.
	if i.lastParserID >= math.MaxInt32 {
		return nil, ResourceLimit("parser_ids", math.MaxInt32, uint64(i.lastParserID)+1)
	}

	i.lastParserID++
	parser = &PreparedParser{grammar: i, ops: ops, snapshot: snapshot, id: i.lastParserID}
	if err := parser.prepare(ctx); err != nil {
		return nil, err
	}

	return parser, nil
}

func (p *PreparedParser) prepare(ctx context.Context) error {
	_, err := p.grammar.callConfigured(ctx, p.ops.Prepare, p.snapshot, uint64(p.id))
	return err
}

// ParsePrepared validates the entire response before releasing the grammar.
// Only internal wire decoders may run here. Host projections run after it returns.
func ParsePrepared[T any](ctx context.Context, p *PreparedParser, source string, mode uint64, decode func([]byte) (T, error)) (result T, err error) {
	if p == nil || p.grammar == nil {
		return result, failure(ErrorCodeDisposed, "prepared parser is closed")
	}

	defer func() { err = WithOperation(err, p.ops.Parse.OperationName()) }()

	i := p.grammar
	if err := i.lockOpen(ctx); err != nil {
		return result, err
	}

	defer i.unlock()

	if p.closed {
		return result, failure(ErrorCodeDisposed, "prepared parser is closed")
	}

	if p.id == 0 {
		raw, err := i.callConfigured(ctx, p.ops.Parse, source, mode)
		if err != nil {
			return result, err
		}

		return decodeSuccess(i, raw, decode)
	}

	raw, err := i.callConfigured(ctx, p.ops.Parse, source, uint64(p.id), mode)
	var detail *Error

	// A cache eviction and a fresh module both lose the native plan. Keep
	// restoration and the single retry together so no sibling can evict it.
	if errors.As(err, &detail) && detail.Code == "not_configured" {
		if err := p.prepare(ctx); err != nil {
			return result, err
		}

		raw, err = i.call(ctx, p.ops.Parse, source, uint64(p.id), mode)
	}

	if err != nil {
		return result, err
	}

	return decodeSuccess(i, raw, decode)
}

// Close drops this plan without reopening a discarded module.
func (p *PreparedParser) Close() error {
	if p == nil || p.grammar == nil {
		return nil
	}

	i := p.grammar
	ctx := context.Background()
	if err := i.lockOpen(ctx); err != nil {
		// A closed grammar or runtime already owns the cleanup.
		return nil
	}

	defer i.unlock()

	if p.closed {
		return nil
	}

	p.closed = true
	if p.id == 0 || i.module == nil {
		return nil
	}

	_, err := i.call(ctx, p.ops.Drop, "", uint64(p.id))
	return WithOperation(err, p.ops.Drop.OperationName())
}
