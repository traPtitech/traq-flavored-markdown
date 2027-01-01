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

interface Allocation {
  readers: number
  index: number
}

type HostStep = (values: unknown[], document: Document | undefined) => void

// Insertion order is the left-to-right evaluation order, with shared inputs visited once.
function schedule(root: Step) {
  const order = new Map<Step, Allocation>()
  const native: WasmProjection<unknown>[] = []
  const pending = [{ step: root, expanded: false }]

  while (pending.length) {
    const { step, expanded } = pending.pop()!
    const existing = order.get(step)
    if (existing) {
      existing.readers++
      continue
    }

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

    // Decoders populate the first slots before any host transform runs.
    const index = step.kind === 'native' ? native.push(step.projection) - 1 : -1
    order.set(step, { readers: 1, index })
  }

  return { order, native }
}

// Keep evaluation closures independent of the definition graph and its allocation table.
function documentStep(target: number): HostStep {
  return (values, document) => {
    values[target] = document
  }
}

function mapStep(
  target: number,
  source: number,
  transform: (value: unknown) => unknown
): HostStep {
  return values => {
    const value = transform(values[source])
    assertSynchronous(value)
    values[target] = value
  }
}

function combineStep(
  target: number,
  entries: readonly (readonly [string, number])[]
): HostStep {
  return values => {
    values[target] = Object.fromEntries(
      entries.map(([key, index]) => [key, values[index]])
    )
  }
}

function compile(root: Step, schema: DocumentSchema) {
  const { order, native } = schedule(root)
  const steps: HostStep[] = []
  const available: number[] = []
  let size = native.length
  let document: DocumentOutput = 'omit'

  function input(step: Step) {
    const slot = order.get(step)!
    if (--slot.readers === 0) available.push(slot.index)
    return slot.index
  }

  // Each host step reads all inputs before writing its result.
  function allocate(slot: Allocation) {
    slot.index = available.pop() ?? size++
    return slot.index
  }

  for (const [step, slot] of order) {
    switch (step.kind) {
      case 'native':
        break

      case 'ast': {
        if (schema !== step.schema) {
          throw new TypeError('The AST output belongs to a different schema')
        }

        if (step.syntax) document = 'withSyntax'
        else if (document === 'omit') document = 'plain'

        steps.push(documentStep(allocate(slot)))
        break
      }

      case 'map': {
        const source = input(step.input)
        steps.push(mapStep(allocate(slot), source, step.transform))
        break
      }

      case 'combine': {
        const entries = step.entries.map(
          ([key, child]) => [key, input(child)] as const
        )
        steps.push(combineStep(allocate(slot), entries))
        break
      }
    }
  }

  return { native, steps, document, result: order.get(root)!.index }
}

export function planOutput<T>(output: Output<T>, schema: DocumentSchema) {
  const { native, steps, document, result } = compile(stepOf(output), schema)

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
      const values = decodeProjections(operation, source, native, parts)

      for (const run of steps) run(values, document)

      return values[result] as T
    }
  }
}
