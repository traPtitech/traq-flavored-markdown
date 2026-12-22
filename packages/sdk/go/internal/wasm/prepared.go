package wasm

import (
	"context"
	"errors"
	"math"
)

// ParserOperations are the negotiated exports of the output extension.
type ParserOperations struct {
	Prepare Operation
	Parse   Operation
	Drop    Operation
}

// PreparedParser shares the grammar's execution gate and survives module replacement.
type PreparedParser struct {
	grammar  *Instance
	ops      ParserOperations
	snapshot string
	id       uint32
	closed   bool
}

func (i *Instance) PrepareParser(ctx context.Context, ops ParserOperations, snapshot string) (parser *PreparedParser, err error) {
	defer func() { err = WithOperation(err, ops.Prepare.OperationName()) }()

	if err := i.lockOpen(ctx); err != nil {
		return nil, err
	}

	defer i.unlock()

	// IDs outlive individual Wasm modules. Reusing one could alias an evicted plan.
	if i.lastParserID >= math.MaxInt32 {
		return nil, resource("parser_ids")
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
	if i.module == nil {
		return nil
	}

	_, err := i.call(ctx, p.ops.Drop, "", uint64(p.id))
	return WithOperation(err, p.ops.Drop.OperationName())
}
