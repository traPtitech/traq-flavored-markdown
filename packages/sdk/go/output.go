package markdown

import (
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// OutputSource accepts an output or a selection such as ASTOutput.
type OutputSource[T any] interface {
	request() Output[T]
}

// Output describes a reusable computation. Copies retain the same identity.
type Output[T any] struct {
	definition *definition[T]
}

func (o Output[T]) request() Output[T] { return o }

type definition[T any] struct {
	dependencies []step
	prepare      func(*outputPlan) slot[T]
}

func (d *definition[T]) inputs() []step            { return d.dependencies }
func (d *definition[T]) emit(plan *outputPlan) int { return int(d.prepare(plan)) }

func output[T any](inputs []step, prepare func(*outputPlan) slot[T]) Output[T] {
	return Output[T]{definition: &definition[T]{dependencies: inputs, prepare: prepare}}
}

func request[T any](source OutputSource[T]) Output[T] {
	if source == nil || reflect.ValueOf(source).Kind() == reflect.Pointer && reflect.ValueOf(source).IsNil() {
		return Output[T]{}
	}

	return source.request()
}

// Map transforms a result once per call, after releasing any Wasm session lock.
func (o Output[T]) Map[R any](transform func(T) (R, error)) Output[R] {
	if transform == nil || o.definition == nil {
		return Output[R]{}
	}

	return output([]step{o.definition}, func(plan *outputPlan) slot[R] {
		input := plan.input(o)
		return host(plan, func(call *evaluation) (R, error) {
			return transform(input.read(call.values))
		})
	})
}

// Combine evaluates the inputs in order and assembles their result.
func Combine[A, B, R any](left OutputSource[A], right OutputSource[B], combine func(A, B) (R, error)) Output[R] {
	if combine == nil {
		return Output[R]{}
	}

	a, b := request(left), request(right)
	if a.definition == nil || b.definition == nil {
		return Output[R]{}
	}

	return output([]step{a.definition, b.definition}, func(plan *outputPlan) slot[R] {
		first := plan.input(a)
		second := plan.input(b)
		return host(plan, func(call *evaluation) (R, error) {
			return combine(first.read(call.values), second.read(call.values))
		})
	})
}

// ASTOutput selects the shared read-only tree.
type ASTOutput struct{ Output[Document] }

func AST() ASTOutput {
	return ASTOutput{output(nil, func(plan *outputPlan) slot[Document] {
		plan.document = max(plan.document, documentOnly)
		return host(plan, func(call *evaluation) (Document, error) { return call.document, nil })
	})}
}

// WithSyntax retains the markers for the same tree.
func (ASTOutput) WithSyntax() Output[SyntaxDocument] {
	return output(nil, func(plan *outputPlan) slot[SyntaxDocument] {
		plan.document = documentWithSyntax
		return host(plan, func(call *evaluation) (SyntaxDocument, error) { return call.document.(SyntaxDocument), nil })
	})
}

type projection struct {
	extension  spi.WasmExtension
	operations spi.OutputOperations
	request    func() (any, error)
	decode     func(string, []byte, []any) error
}

// NativeOutput connects a runtime extension to the output planner.
// The request validates its options before encoding. The decoder receives an owned
// projection after the session lock is released and may reenter the session.
func NativeOutput[T any](extension spi.WasmExtension, operations spi.OutputOperations, request func() (any, error), decode func(string, []byte) (T, error)) Output[T] {
	if request == nil || decode == nil {
		return Output[T]{}
	}

	return output(nil, func(plan *outputPlan) slot[T] {
		index := slot[T](plan.newSlot())
		plan.native = append(plan.native, projection{
			extension: extension, operations: operations, request: request,
			decode: func(source string, raw []byte, values []any) error {
				result, err := decode(source, raw)
				if err != nil {
					return err
				}

				values[index] = value[T]{result}
				return nil
			},
		})

		return index
	})
}
