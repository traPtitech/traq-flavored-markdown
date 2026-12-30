import type { DocumentSchema } from '@traq-flavored-markdown/core'
import type { Synchronous } from '@traq-flavored-markdown/core/validation'

import type { projectionRoles } from '../generated/projection.js'
import type { Output } from './api.js'
import type { WasmExtension, WasmOperation } from './types.js'

type PreparedOperations = {
  [K in keyof typeof projectionRoles]: WasmOperation &
    (typeof projectionRoles)[K]
}

export interface WasmProjection<T> {
  extension: Pick<WasmExtension, 'name' | 'id'>
  operations: PreparedOperations
  request: unknown
  decode(value: unknown, source: string): Synchronous<T>
}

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
