import {
  type SourceEdit,
  SourceText,
  type Span
} from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import {
  type Reference,
  type ReferenceKind,
  contractValues,
  definitions
} from '@traq-flavored-markdown/plugin-traq/nodes'

import { referenceId } from './reference-id.js'

export function encodeReference({
  type,
  id,
  label
}: Readonly<Reference>): string {
  if (!definitions.Reference.validateData({ type, id, label })) {
    throw new TypeError('Invalid traQ reference')
  }

  utf8ByteLength(id)
  utf8ByteLength(label)
  return '!' + JSON.stringify({ type, raw: label, id })
}

export interface ReferenceEmbeddingCandidate extends Span {
  kind: ReferenceKind
  name: string
  raw: string
}

export interface ReferenceEmbeddingPlan {
  readonly candidates: readonly Readonly<ReferenceEmbeddingCandidate>[]
  apply(
    resolve: (kind: ReferenceKind, name: string) => string | undefined
  ): string
}

interface ReferencePrefix {
  readonly end: number
  readonly name: string
  readonly kinds: readonly ReferenceKind[]
}

interface ReferenceTarget {
  readonly start: number
  readonly raw: string
  readonly prefixes: readonly ReferencePrefix[]
}

function bindTargets(text: SourceText, input: readonly ReferenceTarget[]) {
  let previousStart = 0

  // Check even the alternatives that an earlier successful lookup will skip.
  return Array.from(input, ({ start, raw, prefixes }) => {
    const longest = prefixes[0]
    if (
      !longest ||
      start < previousStart ||
      !text.isBoundary(start) ||
      !text.isBoundary(longest.end) ||
      longest.end <= start ||
      text.slice({ start, end: longest.end }) !== raw
    ) {
      throw new TypeError('Embedding plan does not match source')
    }

    previousStart = start
    let previousEnd = Infinity

    const choices = Array.from(prefixes, ({ end, name, kinds }) => {
      if (
        end <= start ||
        end >= previousEnd ||
        !text.isBoundary(end) ||
        !kinds.length ||
        !kinds.every(kind => contractValues.ReferenceKind.includes(kind)) ||
        typeof name !== 'string' ||
        !name.isWellFormed()
      ) {
        throw new TypeError('Embedding plan does not match source')
      }

      previousEnd = end
      return { end, name, kinds: [...kinds] }
    })

    return { start, prefixes: choices }
  })
}

export function bindReferenceEmbedding(
  source: string,
  input: readonly ReferenceTarget[]
): ReferenceEmbeddingPlan {
  const text = new SourceText(source)
  const targets = bindTargets(text, input)
  let candidates: ReferenceEmbeddingPlan['candidates'] | undefined

  function* enumerate() {
    for (const { start, prefixes } of targets) {
      for (const { end, name, kinds } of prefixes) {
        const raw = text.slice({ start, end })

        for (const kind of kinds) {
          yield Object.freeze({ start, end, raw, name, kind })
        }
      }
    }
  }

  const bound: ReferenceEmbeddingPlan = {
    get candidates() {
      return (candidates ??= Object.freeze([...enumerate()]))
    },
    apply(resolve) {
      let position = 0
      const edits: SourceEdit[] = []

      target: for (const { start, prefixes } of targets) {
        if (start < position) continue

        for (const { end, name, kinds } of prefixes) {
          for (const kind of kinds) {
            const id = resolve(kind, name)
            if (!id) continue

            if (!referenceId(id)) {
              utf8ByteLength(id)
              throw new TypeError('Reference resolver returned an invalid UUID')
            }

            const span = { start, end }
            edits.push({
              span,
              text: encodeReference({ type: kind, label: text.slice(span), id })
            })
            position = end
            continue target
          }
        }
      }

      return text.replace(edits)
    }
  }

  return Object.freeze(bound)
}
