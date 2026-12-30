import { SourceText } from '@traq-flavored-markdown/core'
import type { ReferenceEmbeddingCandidate } from '@traq-flavored-markdown/profile-traq/messages'
import { bindReferenceEmbedding } from '@traq-flavored-markdown/profile-traq/spi'

import { isReferenceEmbeddingPlan } from './generated/processing.js'

export function decodeReferenceEmbedding(value: unknown, source: string) {
  if (!isReferenceEmbeddingPlan(value)) {
    throw new TypeError('Malformed Wasm reference embedding plan')
  }

  const text = new SourceText(source)
  const candidates: ReferenceEmbeddingCandidate[] = []

  for (const { start, raw, prefixes } of value.targets) {
    if (!prefixes.length) throw new TypeError('Missing reference prefixes')
    let previousEnd: number | undefined

    for (const { end, name, kinds } of prefixes) {
      if (!kinds.length || (previousEnd !== undefined && end >= previousEnd)) {
        throw new TypeError('Invalid reference prefix')
      }

      const label = previousEnd === undefined ? raw : text.slice({ start, end })

      for (const kind of kinds) {
        candidates.push({ start, end, kind, name, raw: label })
      }

      previousEnd = end
    }
  }

  return bindReferenceEmbedding(text, candidates)
}
