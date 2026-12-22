package markdown

import (
	"context"
	"encoding/json"
	"fmt"
	"unicode/utf8"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// Output selects a result and its destination for Process or ProcessInline.
type Output = wasm.Output

// AST requests the document shared by all host projections.
func AST(target **Document) Output {
	return Project(target, func(doc *Document) (*Document, error) { return doc, nil })
}

// Project runs a host function against the batch's document.
func Project[T any](target *T, project func(*Document) (T, error)) Output {
	return wasm.Project(target, project)
}

// Process parses once and writes the selected outputs only after every projection succeeds.
func (p *Parser) Process(ctx context.Context, source string, outputs ...Output) error {
	return p.process(ctx, source, parseDocumentMode, outputs)
}

// ProcessInline processes a single inline fragment.
func (p *Parser) ProcessInline(ctx context.Context, source string, outputs ...Output) error {
	return p.process(ctx, source, parseInlineMode, outputs)
}

func (p *Parser) process(ctx context.Context, source string, mode uint64, outputs []Output) error {
	if p == nil || p.instance == nil {
		return &Error{Code: ErrorCodeDisposed, Message: "Wasm parser is closed"}
	}

	if len(outputs) == 0 {
		return &Error{Code: ErrorCodeInvalidRequest, Message: "at least one output is required"}
	}

	var native []*wasm.Projection
	for _, out := range outputs {
		task := wasm.Describe(out)
		if task.Err != nil {
			return task.Err
		}

		if task.Native != nil {
			native = append(native, task.Native)
		} else if task.Host == nil {
			return &Error{Code: ErrorCodeInvalidRequest, Message: "an output requires a destination and projection"}
		}
	}

	var doc *Document
	var parts []json.RawMessage
	var err error

	if len(native) == 0 {
		doc, err = p.parse(ctx, source, mode)
	} else {
		doc, parts, err = p.projectWasm(ctx, source, mode, native, len(native) != len(outputs))
	}
	if err != nil {
		return err
	}

	operation := operationParse.OperationName()
	if len(native) != 0 {
		operation = native[0].Operation.OperationName()
	}

	commit := make([]func(), len(outputs))
	for i, out := range outputs {
		if err := ctx.Err(); err != nil {
			return wasm.WithOperation(err, operation)
		}

		task := wasm.Describe(out)
		if task.Host != nil {
			commit[i], err = task.Host(doc)
		} else {
			commit[i], err = task.Native.Decode(source, parts[0])
			parts = parts[1:]
			err = wasm.WithOperation(err, task.Native.Operation.OperationName())
		}
		if err != nil {
			return err
		}
	}

	if err := ctx.Err(); err != nil {
		return wasm.WithOperation(err, operation)
	}

	for _, publish := range commit {
		publish()
	}

	return nil
}

func (p *Parser) projectWasm(
	ctx context.Context,
	source string,
	mode uint64,
	native []*wasm.Projection,
	needsAST bool,
) (doc *Document, parts []json.RawMessage, err error) {
	first := native[0]
	operation := first.Operation
	defer func() { err = wasm.WithOperation(err, operation.OperationName()) }()

	if _, err := p.extensions.exportsFor(first.Extension, operation.Export); err != nil {
		return nil, nil, err
	}

	jobs := make([]any, 0, len(native))
	for _, job := range native {
		if job.Extension.Name != first.Extension.Name || job.Extension.ID != first.Extension.ID || job.Operation.Export != operation.Export {
			return nil, nil, &Error{Code: ErrorCodeInvalidRequest, Message: "incompatible document projections"}
		}

		if err := job.Check(ctx, p.instance); err != nil {
			return nil, nil, err
		}

		jobs = append(jobs, job.Request)
	}

	if len(source) > p.sourceBytes {
		return nil, nil, &Error{Code: ErrorCodeResourceLimit, Resource: "source_bytes", Message: "source_bytes limit exceeded"}
	}

	if !utf8.ValidString(source) {
		return nil, nil, &Error{Code: ErrorCodeInvalidUTF8, Message: "input is not valid UTF-8"}
	}

	request, err := json.Marshal(struct {
		Source string `json:"source"`
		AST    bool   `json:"ast"`
		Jobs   []any  `json:"jobs"`
	}{source, needsAST, jobs})
	if err != nil {
		return nil, nil, &Error{Code: ErrorCodeInvalidRequest, Message: "invalid document projection input", Cause: err}
	}

	reply, err := wasm.CallDecoded(ctx, p.instance, operation, string(request), func(raw []byte) (projectionReply, error) {
		return p.readProjectionReply(raw, source, needsAST, len(native))
	}, mode)
	if err != nil {
		return nil, nil, err
	}

	if reply.frame != nil {
		doc, err = p.bindDocument(ctx, reply.frame)
		if err != nil {
			return nil, nil, err
		}
	}

	return doc, reply.parts, nil
}

type projectionReply struct {
	frame *ast.Frame
	parts []json.RawMessage
}

func (p *Parser) readProjectionReply(raw []byte, source string, needsAST bool, count int) (projectionReply, error) {
	var frame *ast.Frame
	var results json.RawMessage

	if needsAST {
		parsed, err := p.layout.ReadFrame(raw, source)
		if err != nil {
			return projectionReply{}, err
		}

		if len(parsed.Syntax) != 0 || parsed.Source() != source || contract.ValidateJSON(parsed.Results) != nil {
			return projectionReply{}, fmt.Errorf("invalid projection document")
		}

		frame, results = parsed, parsed.Results
	} else {
		reply, err := decodeJSON[map[string]json.RawMessage](raw)
		if err != nil || len(reply) != 1 {
			return projectionReply{}, fmt.Errorf("invalid projection reply")
		}

		results = reply["results"]
	}

	parts, err := decodeJSON[[]json.RawMessage](results)
	if err != nil || len(parts) != count {
		return projectionReply{}, fmt.Errorf("malformed Wasm document projections")
	}

	return projectionReply{frame: frame, parts: parts}, nil
}
