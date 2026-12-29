import type { Document, DocumentSchema } from '@traq-flavored-markdown/core'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'

import type { DocumentOutput } from '../generated/projection.js'
import type { Output } from './api.js'
import type { WasmProjection } from './native.js'

export type Step =
  | { kind: 'ast'; schema: DocumentSchema; syntax: boolean }
  | { kind: 'native'; projection: WasmProjection<unknown> }
  | { kind: 'map'; input: Step; transform: (value: unknown) => unknown }
  | { kind: 'combine'; entries: [string, Step][] }

const steps = new WeakMap<object, Step>()

export function stepOf(output: object): Step {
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

interface Evaluation {
  readonly values: readonly unknown[]
  readonly nativeResults: readonly unknown[]
  readonly document: Document | undefined
}

type Evaluate = (call: Evaluation) => unknown

/** Assign a slot to each output identity once, even across nested combinations. */
export function planOutput<T>(output: Output<T>, schema: DocumentSchema) {
  const slots = new Map<Step, number>()
  const native: WasmProjection<unknown>[] = []
  const evaluate: Evaluate[] = []
  let document: DocumentOutput = 'omit'

  function visit(step: Step): number {
    const existing = slots.get(step)
    if (existing !== undefined) return existing

    const run = compile(step)
    const slot = evaluate.push(run) - 1
    slots.set(step, slot)
    return slot
  }

  function compile(step: Step): Evaluate {
    switch (step.kind) {
      case 'ast':
        if (schema !== step.schema) {
          throw new TypeError('The AST output belongs to a different schema')
        }

        if (step.syntax) document = 'withSyntax'
        else if (document === 'omit') document = 'plain'

        return call => call.document

      case 'native': {
        const index = native.push(step.projection) - 1
        return call => call.nativeResults[index]
      }

      case 'map': {
        const { transform } = step
        const input = visit(step.input)
        return call => {
          const value = transform(call.values[input])
          assertSynchronous(value)

          return value
        }
      }

      case 'combine': {
        const entries = step.entries.map(
          ([key, input]) => [key, visit(input)] as const
        )

        return call =>
          Object.fromEntries(
            entries.map(([key, input]) => [key, call.values[input]])
          )
      }
    }
  }

  const last = visit(stepOf(output))

  return {
    get document(): DocumentOutput {
      return document
    },
    native,
    finish(nativeResults: readonly unknown[], document?: Document): T {
      const values: unknown[] = []
      const call = { values, nativeResults, document }

      for (const run of evaluate) values.push(run(call))

      return values[last] as T
    }
  }
}
