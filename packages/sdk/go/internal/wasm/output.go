package wasm

import (
	"context"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

// Output records how to compute a result and publish it after a successful batch.
type Output struct{ task Task }

func FailedOutput(err error) Output { return Output{task: Task{Err: err}} }

type Task struct {
	Err    error
	Host   func(*ast.Document) (func(), error)
	Native *Projection
}

type Projection struct {
	Extension WasmExtension
	Operation Operation
	Request   any
	Decode    func(string, []byte) (func(), error)
	session   *WasmSession
}

func Describe(output Output) Task { return output.task }

func assignment[T any](target *T, value T, err error) (func(), error) {
	if err != nil {
		return nil, err
	}

	return func() { *target = value }, nil
}

func Project[T any](target *T, project func(*ast.Document) (T, error)) Output {
	if target == nil || project == nil {
		return Output{}
	}

	return Output{Task{Host: func(document *ast.Document) (func(), error) {
		value, err := project(document)
		return assignment(target, value, err)
	}}}
}

func ProjectWasm[T any](target *T, extension WasmExtension, operation Operation, request any, session *WasmSession, decode func(string, []byte) (T, error)) Output {
	if target == nil || decode == nil {
		return Output{}
	}

	return Output{Task{Native: &Projection{
		Extension: extension,
		Operation: operation,
		Request:   request,
		session:   session,
		Decode: func(source string, raw []byte) (func(), error) {
			value, err := decode(source, raw)
			return assignment(target, value, err)
		},
	}}}
}

func (p *Projection) Check(ctx context.Context, parser *Instance) error {
	if p.session == nil {
		return nil
	}

	if err := p.session.CheckOpen(ctx); err != nil {
		return err
	}

	if p.session.instance.runtime != parser.runtime {
		return failure("invalid_request", "processor and parser belong to different runtimes")
	}

	return nil
}
