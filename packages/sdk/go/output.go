package markdown

import (
	"reflect"

	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"
)

// OutputSource allows a processor to provide an output by embedding Output[T].
type OutputSource[T any] interface {
	request() Output[T]
}

// Output describes a reusable computation. Copies retain the same identity.
type Output[T any] struct {
	definition *definition[T]
}

func (o Output[T]) request() Output[T] { return o }

type definition[T any] struct {
	prepare func(*outputPlan) (slot[T], error)
}

func output[T any](prepare func(*outputPlan) (slot[T], error)) Output[T] {
	return Output[T]{definition: &definition[T]{prepare: prepare}}
}

func request[T any](source OutputSource[T]) Output[T] {
	if source == nil || reflect.ValueOf(source).Kind() == reflect.Pointer && reflect.ValueOf(source).IsNil() {
		return Output[T]{}
	}

	return source.request()
}

func (o Output[T]) prepare(plan *outputPlan) (slot[T], error) {
	if o.definition == nil {
		return 0, &Error{Code: ErrorCodeInvalidRequest, Message: "an output is required"}
	}

	if index, ok := plan.slots[o.definition]; ok {
		return slot[T](index), nil
	}

	index, err := o.definition.prepare(plan)
	if err == nil {
		plan.slots[o.definition] = int(index)
	}

	return index, err
}

// Each slot has one writer. Boxing keeps a nil interface of type T readable.
type slot[T any] int
type value[T any] struct{ result T }

func (s slot[T]) read(values []any) T { return values[s].(value[T]).result }

type evaluation struct {
	document Document
	values   []any
}

type outputPlan struct {
	slots    map[any]int
	document documentOutput
	native   []projection
	host     []func(*evaluation) error
}

func host[T any](plan *outputPlan, compute func(*evaluation) (T, error)) slot[T] {
	index := slot[T](len(plan.slots))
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

// Map transforms a result once per call, after releasing any Wasm session lock.
func (o Output[T]) Map[R any](transform func(T) (R, error)) Output[R] {
	if transform == nil {
		return Output[R]{}
	}

	return output(func(plan *outputPlan) (slot[R], error) {
		input, err := o.prepare(plan)
		if err != nil {
			return 0, err
		}

		return host(plan, func(call *evaluation) (R, error) {
			return transform(input.read(call.values))
		}), nil
	})
}

// Combine evaluates the inputs in order and assembles their result.
func Combine[A, B, R any](left OutputSource[A], right OutputSource[B], combine func(A, B) (R, error)) Output[R] {
	if combine == nil {
		return Output[R]{}
	}

	a, b := request(left), request(right)
	return output(func(plan *outputPlan) (slot[R], error) {
		first, err := a.prepare(plan)
		if err != nil {
			return 0, err
		}

		second, err := b.prepare(plan)
		if err != nil {
			return 0, err
		}

		return host(plan, func(call *evaluation) (R, error) {
			return combine(first.read(call.values), second.read(call.values))
		}), nil
	})
}

// ASTOutput selects the shared read-only tree.
type ASTOutput struct{ Output[Document] }

func AST() ASTOutput {
	return ASTOutput{output(func(plan *outputPlan) (slot[Document], error) {
		plan.document = max(plan.document, documentOnly)
		return host(plan, func(call *evaluation) (Document, error) { return call.document, nil }), nil
	})}
}

// WithSyntax retains the markers for the same tree.
func (ASTOutput) WithSyntax() Output[SyntaxDocument] {
	return output(func(plan *outputPlan) (slot[SyntaxDocument], error) {
		plan.document = documentWithSyntax
		return host(plan, func(call *evaluation) (SyntaxDocument, error) { return call.document.(SyntaxDocument), nil }), nil
	})
}

type projection struct {
	extension  spi.WasmExtension
	operations spi.OutputOperations
	request    func() (any, error)
	session    *spi.WasmSession
	decode     func(string, []byte, []any) error
}

// NativeOutput connects a runtime extension to the output planner.
// The request validates its options before encoding. The wire decoder runs
// under the session lock and must be pure.
func NativeOutput[T any](extension spi.WasmExtension, operations spi.OutputOperations, request func() (any, error), session *spi.WasmSession, decode func(string, []byte) (T, error)) Output[T] {
	if request == nil || decode == nil {
		return Output[T]{}
	}

	return output(func(plan *outputPlan) (slot[T], error) {
		index := slot[T](len(plan.slots))
		plan.native = append(plan.native, projection{
			extension: extension, operations: operations, request: request, session: session,
			decode: func(source string, raw []byte, values []any) error {
				result, err := decode(source, raw)
				if err != nil {
					return err
				}

				values[index] = value[T]{result}
				return nil
			},
		})

		return index, nil
	})
}
