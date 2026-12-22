import type {
  Document,
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core'

import type { WasmProjection } from './native.js'
import type { SyntaxDocument } from './syntax.js'

declare const result: unique symbol

type Synchronous<T> = [Extract<T, PromiseLike<unknown>>] extends [never]
  ? T
  : never

export interface Output<T> {
  readonly [result]: T
  map<R>(transform: (value: T) => R & Synchronous<R>): Output<R>
}

export interface AstOutput<V extends NodeVariant> extends Output<Document<V>> {
  withSyntax(): Output<SyntaxDocument<V>>
}

type Step =
  | { kind: 'ast'; schema: DocumentSchema; syntax: boolean }
  | { kind: 'native'; projection: WasmProjection<unknown> }
  | { kind: 'map'; input: Step; transform: (value: unknown) => unknown }
  | { kind: 'combine'; entries: [string, Step][] }

const steps = new WeakMap<object, Step>()

function stepOf(output: object): Step {
  const step = steps.get(output)
  if (!step) throw new TypeError('Expected an Output')
  return step
}

export function defineOutput<T, Methods extends object>(
  step: Step,
  methods: Methods
): Output<T> & Methods {
  const output = Object.freeze({
    ...methods,
    map(transform: (value: unknown) => unknown) {
      if (typeof transform !== 'function') {
        throw new TypeError('Expected a synchronous output transform')
      }

      return defineOutput({ kind: 'map', input: step, transform }, {})
    }
  }) as Output<T> & Methods

  steps.set(output, step)
  return output
}

/** Give a derived output profile-specific methods while preserving the shared input step. */
export function deriveOutput<T, R, Methods extends object>(
  input: Output<T>,
  transform: (value: T) => R,
  methods: Methods
): Output<R> & Methods {
  return defineOutput(
    {
      kind: 'map',
      input: stepOf(input),
      transform: value => transform(value as T)
    },
    methods
  )
}

export function createAst<V extends NodeVariant>(
  schema: DocumentSchema<V>
): AstOutput<V> {
  const syntax = defineOutput<SyntaxDocument<V>, object>(
    { kind: 'ast', schema, syntax: true },
    {}
  )

  return defineOutput(
    { kind: 'ast', schema, syntax: false },
    {
      withSyntax: () => syntax
    }
  )
}

type Combined<O> = string extends keyof O
  ? Record<string, unknown>
  : { [K in keyof O]: O[K] extends Output<infer T> ? T : never }

export function combine<O extends Record<string, Output<unknown>>>(
  outputs: O & Record<Extract<keyof O, symbol>, never>
): Output<Combined<O>> {
  const entries: [string, Step][] = []

  for (const key of Reflect.ownKeys(outputs)) {
    if (
      typeof key !== 'string' ||
      !Object.prototype.propertyIsEnumerable.call(outputs, key)
    ) {
      throw new TypeError('Expected enumerable string output names')
    }

    entries.push([key, stepOf(outputs[key]!)])
  }

  if (!entries.length) throw new TypeError('Expected at least one output')
  return defineOutput({ kind: 'combine', entries }, {})
}

type Evaluation = (
  values: readonly unknown[],
  nativeResults: readonly unknown[],
  document?: Document
) => unknown

function synchronous(value: unknown): unknown {
  if (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    'then' in value &&
    typeof value.then === 'function'
  ) {
    throw new TypeError('Output transforms must be synchronous')
  }

  return value
}

/** Assign a slot to each output identity once, even across nested combinations. */
export function planOutput<T>(output: Output<T>, schema: DocumentSchema) {
  const slots = new Map<Step, number>()
  const native: WasmProjection<unknown>[] = []
  const evaluate: Evaluation[] = []
  let ast = false
  let syntax = false

  function visit(step: Step): number {
    const existing = slots.get(step)
    if (existing !== undefined) return existing

    const run = compile(step)
    const slot = evaluate.push(run) - 1
    slots.set(step, slot)
    return slot
  }

  function compile(step: Step): Evaluation {
    switch (step.kind) {
      case 'ast':
        if (schema !== step.schema) {
          throw new TypeError('The AST output belongs to a different schema')
        }

        ast = true
        syntax ||= step.syntax
        return (_, __, document) => document

      case 'native': {
        const index = native.push(step.projection) - 1
        return (_, nativeResults) => nativeResults[index]
      }

      case 'map': {
        const { transform } = step
        const input = visit(step.input)
        return values => synchronous(transform(values[input]))
      }

      case 'combine': {
        const entries = step.entries.map(
          ([key, input]) => [key, visit(input)] as const
        )
        return values =>
          Object.fromEntries(
            entries.map(([key, input]) => [key, values[input]])
          )
      }
    }
  }

  const last = visit(stepOf(output))

  return {
    ast,
    syntax,
    native,
    finish(nativeResults: readonly unknown[], document?: Document): T {
      const values: unknown[] = []
      for (const run of evaluate) {
        values.push(run(values, nativeResults, document))
      }

      return values[last] as T
    }
  }
}
