import { expect, test } from 'bun:test'

import { decodeReferenceEmbedding } from '../src/reference-embedding.js'

const prefix = { end: 2, count: 1, name: 'a', kinds: ['user', 'group'] }
const target = { start: 0, raw: '@a', prefixes: [prefix] }

test('Wasm responses must match the contract and the source', () => {
  for (const value of [
    null,
    {},
    { targets: [{ ...target, prefixes: [{ ...prefix, kinds: ['file'] }] }] },
    { targets: [{ ...target, prefixes: [{ ...prefix, count: 33 }] }] },
    { targets: [{ ...target, prefixes: Array(33).fill(prefix) }] },
    {
      targets: [
        {
          ...target,
          prefixes: [{ ...prefix, kinds: ['user', 'group', 'user'] }]
        }
      ]
    },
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
  const longest = { end: 5, count: 1, name: 'a日', kinds: ['group'] }

  for (const prefixes of [
    [],
    [{ ...longest, kinds: [] }],
    [{ ...longest, count: 0 }],
    [{ ...longest, count: 2, name: 'ab' }],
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

test('grouped lookups own their input and materialize candidates on demand', () => {
  const kinds = ['user', 'group']
  const prefixes = [{ end: 3, count: 2, name: 'ab', kinds }]

  for (const invalid of [
    [{ end: 3, count: 2, name: 'a日', kinds }],
    [...prefixes, prefix]
  ]) {
    expect(() =>
      decodeReferenceEmbedding(
        { targets: [{ start: 0, raw: '@ab', prefixes: invalid }] },
        '@ab'
      )
    ).toThrow(/match source/)
  }

  const plan = decodeReferenceEmbedding(
    { targets: [{ start: 0, raw: '@ab', prefixes }] },
    '@ab'
  )
  kinds.length = 0
  prefixes.length = 0

  const seen: string[] = []
  const result = plan.apply((kind, name) => {
    seen.push(kind + '/' + name)
    return name === 'a' ? '00000000-0000-0000-0000-000000000001' : undefined
  })

  expect(seen).toEqual(['user/ab', 'group/ab', 'user/a'])
  expect(result).toEndWith('}b')
  expect(plan.candidates).toHaveLength(4)
  expect(plan.candidates).toBe(plan.candidates)
  expect(Object.isFrozen(plan.candidates)).toBe(true)
})
