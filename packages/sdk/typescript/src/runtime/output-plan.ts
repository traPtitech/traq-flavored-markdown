import type { Document, DocumentSchema } from '@traq-flavored-markdown/core'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'

import type { DocumentOutput } from '../generated/projection.js'
import type { Output } from './api.js'
import {
  type OutputSession,
  type ProjectionReply,
  type RequestedDocument,
  decodeProjections,
  prepareJobs,
  readProjections
} from './native.js'
import { type Step, type WasmProjection, stepOf } from './output-step.js'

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
        const input = slots.get(step.input)!
        return call => {
          const value = transform(call.values[input])
          assertSynchronous(value)

          return value
        }
      }

      case 'combine': {
        const entries = step.entries.map(
          ([key, input]) => [key, slots.get(input)!] as const
        )

        return call =>
          Object.fromEntries(
            entries.map(([key, input]) => [key, call.values[input]])
          )
      }
    }
  }

  // Compile children before their parents without consuming the host call stack.
  const root = stepOf(output)
  const pending = [{ step: root, expanded: false }]

  while (pending.length) {
    const { step, expanded } = pending.pop()!
    if (slots.has(step)) continue

    if (!expanded && (step.kind === 'map' || step.kind === 'combine')) {
      pending.push({ step, expanded: true })

      if (step.kind === 'map') {
        pending.push({ step: step.input, expanded: false })
      } else {
        for (let i = step.entries.length - 1; i >= 0; i--) {
          pending.push({ step: step.entries[i]![1], expanded: false })
        }
      }

      continue
    }

    slots.set(step, evaluate.push(compile(step)) - 1)
  }

  const last = slots.get(root)!

  return {
    get document(): DocumentOutput {
      return document
    },
    prepare(session: OutputSession, target: 'parser' | 'processor') {
      return prepareJobs(session, native, target)
    },
    read(value: unknown, requested?: RequestedDocument) {
      return readProjections(value, native.length, requested)
    },
    // Extension decoders and transforms may reenter the session once the reply is owned.
    finish(
      operation: string,
      source: string,
      { parts, document }: ProjectionReply
    ): T {
      const nativeResults = decodeProjections(operation, source, native, parts)
      const values: unknown[] = []
      const call = { values, nativeResults, document }

      for (const run of evaluate) values.push(run(call))

      return values[last] as T
    }
  }
}
