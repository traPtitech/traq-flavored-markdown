import { expect, test } from 'bun:test'

import { decodeReferenceEmbedding } from '../src/reference-embedding.js'

const candidate = {
  start: 0,
  end: 2,
  kind: 'user',
  raw: '@a',
  name: 'a'
} as const

test('Wasm responses must match the contract and the source', () => {
  for (const value of [
    null,
    {},
    { candidates: [{ ...candidate, kind: 'file' }] },
    { candidates: [{ ...candidate, start: '0' }] }
  ]) {
    expect(() => decodeReferenceEmbedding(value, '@a')).toThrow(
      /Malformed Wasm/
    )
  }

  const plan = { candidates: [candidate] }
  expect(() => decodeReferenceEmbedding(plan, '@b')).toThrow(/match source/)
  expect(decodeReferenceEmbedding(plan, '@a').candidates).toEqual([candidate])
})
