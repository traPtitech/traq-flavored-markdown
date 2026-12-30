import { expect, test } from 'bun:test'

import { decodeReferenceEmbedding } from '../src/reference-embedding.js'

const prefix = { end: 2, name: 'a', kinds: ['user', 'group'] }
const target = { start: 0, raw: '@a', prefixes: [prefix] }

test('Wasm responses must match the contract and the source', () => {
  for (const value of [
    null,
    {},
    { targets: [{ ...target, prefixes: [{ ...prefix, kinds: ['file'] }] }] },
    { targets: [{ ...target, start: '0' }] }
  ]) {
    expect(() => decodeReferenceEmbedding(value, '@a')).toThrow(
      /Malformed Wasm/
    )
  }

  const plan = { targets: [target] }
  expect(() => decodeReferenceEmbedding(plan, '@b')).toThrow(/match source/)
  expect(decodeReferenceEmbedding(plan, '@a').candidates).toEqual([
    { start: 0, end: 2, name: 'a', raw: '@a', kind: 'user' },
    { start: 0, end: 2, name: 'a', raw: '@a', kind: 'group' }
  ])
})

test('every prefix is validated before returning a plan', () => {
  const longest = { end: 5, name: 'a日', kinds: ['group'] }

  for (const prefixes of [
    [],
    [{ ...longest, kinds: [] }],
    [longest, longest],
    [longest, { ...prefix, end: 3 }],
    [longest, { ...prefix, end: 0 }]
  ]) {
    expect(() =>
      decodeReferenceEmbedding(
        {
          targets: [{ start: 0, raw: '@A日', prefixes }]
        },
        '@A日'
      )
    ).toThrow()
  }
})
