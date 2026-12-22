import { bindReferenceEmbedding } from '@traq-flavored-markdown/profile-traq/messages'

import { isReferenceEmbeddingPlan } from './generated/processing.js'

export function decodeReferenceEmbedding(value: unknown, source: string) {
  if (!isReferenceEmbeddingPlan(value)) {
    throw new TypeError('Malformed Wasm reference embedding plan')
  }

  return bindReferenceEmbedding(source, value.candidates)
}
