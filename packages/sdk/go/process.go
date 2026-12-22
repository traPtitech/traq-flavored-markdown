package markdown

import (
	"context"
	"encoding/json"
	"unicode/utf8"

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

	output := noDocument
	var native []*wasm.Projection

	for _, out := range outputs {
		task := wasm.Describe(out)
		if task.Err != nil {
			return task.Err
		}

		if task.Native != nil {
			native = append(native, task.Native)
		} else if task.Host != nil {
			output = documentOnly
		} else {
			return &Error{Code: ErrorCodeInvalidRequest, Message: "an output requires a destination and projection"}
		}
	}

	var parsed *ParsedSyntax
	var parts []json.RawMessage
	var err error

	operation := operationParse.OperationName()
	if len(native) == 0 {
		parsed, err = p.parseFrame(ctx, source, mode, operationParse)
	} else {
		operation = native[0].Operation.OperationName()
		parsed, parts, err = p.projectWasm(ctx, source, mode, native, output)
	}

	if err != nil {
		return err
	}

	commit := make([]func(), len(outputs))

	for i, out := range outputs {
		if err := ctx.Err(); err != nil {
			return wasm.WithOperation(err, operation)
		}

		task := wasm.Describe(out)
		if task.Host != nil {
			commit[i], err = task.Host(parsed.document)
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
	output documentOutput,
) (parsed *ParsedSyntax, parts []json.RawMessage, err error) {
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
		Syntax bool   `json:"syntax,omitempty"`
		Jobs   []any  `json:"jobs"`
	}{source, output != noDocument, output == documentWithSyntax, jobs})
	if err != nil {
		return nil, nil, &Error{Code: ErrorCodeInvalidRequest, Message: "invalid document projection input", Cause: err}
	}

	reply, err := wasm.CallDecoded(ctx, p.instance, operation, string(request), func(raw []byte) (parseReply, error) {
		return p.readParseReply(raw, source, output, new(len(native)))
	}, mode)
	if err != nil {
		return nil, nil, err
	}

	if reply.frame != nil {
		parsed, err = p.bindDocument(ctx, reply)
		if err != nil {
			return nil, nil, err
		}
	}

	return parsed, reply.parts, nil
}
