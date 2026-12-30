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

export function bindReferenceEmbedding(
  source: string | SourceText,
  input: readonly ReferenceEmbeddingCandidate[]
): ReferenceEmbeddingPlan {
  const text = typeof source === 'string' ? new SourceText(source) : source
  let previousStart = 0

  // Validate the complete plan before calling application resolvers.
  const candidates = Array.from(input, ({ start, end, raw, name, kind }) => {
    try {
      if (
        start < previousStart ||
        end <= start ||
        text.slice({ start, end }) !== raw
      ) {
        throw new TypeError('Invalid candidate')
      }

      if (!contractValues.ReferenceKind.includes(kind)) {
        throw new TypeError('Invalid lookup kind')
      }

      utf8ByteLength(name)
    } catch {
      throw new TypeError('Embedding plan does not match source')
    }

    previousStart = start
    return Object.freeze({ start, end, raw, name, kind })
  })

  const bound: ReferenceEmbeddingPlan = {
    candidates: Object.freeze(candidates),
    apply(resolve) {
      let position = 0
      const edits: SourceEdit[] = []

      for (const candidate of candidates) {
        const { start, end, raw, kind, name } = candidate

        if (start < position) {
          continue
        }

        const id = resolve(kind, name)
        if (!id) {
          continue
        }

        if (!referenceId(id)) {
          utf8ByteLength(id)
          throw new TypeError('Reference resolver returned an invalid UUID')
        }

        edits.push({
          span: { start, end },
          text: encodeReference({ type: kind, label: raw, id })
        })

        position = end
      }

      return text.replace(edits)
    }
  }
  return Object.freeze(bound)
}
