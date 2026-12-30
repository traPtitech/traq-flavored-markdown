import { expect, test } from 'bun:test'

import {
  type ReferenceEmbeddingCandidate,
  encodeReference
} from '../src/messages.js'
import { bindReferenceEmbedding } from '../src/spi.js'

function bindCandidates(
  source: string,
  candidates: readonly ReferenceEmbeddingCandidate[]
) {
  return bindReferenceEmbedding(
    source,
    candidates.map(({ start, raw, end, name, kind }) => ({
      start,
      raw,
      prefixes: [{ end, count: 1, name, kinds: [kind] }]
    }))
  )
}

const id = '00000000-0000-0000-0000-000000000001'

const candidate: ReferenceEmbeddingCandidate = {
  start: 8,
  end: 10,
  raw: '@a',
  name: 'a',
  kind: 'user'
}

const source = '\uFEFF😀 @a\r\n\0'

test('editing and resolution encode the same escaped reference', () => {
  const label = '@a"\\😀'
  const encoded = encodeReference({ type: 'user', label, id })
  const input = {
    ...candidate,
    start: 0,
    end: new TextEncoder().encode(label).length,
    raw: label
  }

  expect(bindCandidates(label, [input]).apply(() => id)).toBe(encoded)
  expect(JSON.parse(encoded.slice(1))).toEqual({ type: 'user', raw: label, id })
  expect(() => encodeReference({ type: 'user', label: '\ud800', id })).toThrow(
    /surrogate/
  )
})

test('reference edits preserve all original bytes outside validated candidates', () => {
  expect(bindCandidates(source, []).apply(() => undefined)).toBe(source)

  expect(bindCandidates(source, [candidate]).apply(() => id)).toBe(
    '\uFEFF😀 !{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"}\r\n\0'
  )

  expect(bindCandidates(source, [candidate]).apply(() => undefined)).toBe(
    source
  )

  expect(() =>
    bindCandidates(source, [candidate]).apply(() => '\ud800')
  ).toThrow(/surrogate/)
})

test('all candidates are validated before any resolver, including overlapping alternatives', () => {
  let calls = 0

  const resolve = () => {
    calls++
    return id
  }

  for (const bad of [
    { ...candidate, start: 1 },
    { ...candidate, raw: '@other' },
    { ...candidate, name: '\ud800' },
    { ...candidate, kind: 'other' as never }
  ]) {
    expect(() =>
      bindCandidates(source, [candidate, bad]).apply(resolve)
    ).toThrow(/does not match source/)
  }

  expect(calls).toBe(0)
  const tried: string[] = []
  const alternatives = [candidate, { ...candidate, kind: 'group' as const }]

  expect(
    bindCandidates(source, alternatives).apply(kind => {
      tried.push(kind)
      return kind === 'group' ? id : undefined
    })
  ).toContain('"type":"group"')

  expect(tried).toEqual(['user', 'group'])
  tried.length = 0

  bindCandidates(source, alternatives).apply(kind => {
    tried.push(kind)
    return id
  })

  expect(tried).toEqual(['user'])

  tried.length = 0
  expect(() =>
    bindCandidates(source, alternatives).apply(kind => {
      tried.push(kind)
      return 'invalid'
    })
  ).toThrow(/UUID/)

  expect(tried).toEqual(['user'])
})

test('out-of-order candidates fail before any lookup', () => {
  const first = { ...candidate, start: 0, end: 2 }
  const second = { ...candidate, start: 3, end: 5, raw: '@b', name: 'b' }
  let calls = 0

  expect(() =>
    bindCandidates('@a @b', [second, first]).apply(() => {
      calls++
      return id
    })
  ).toThrow(/does not match source/)

  expect(calls).toBe(0)
})

test('resolvers operate on the validated plan even if they mutate the caller copy', () => {
  const source = '@a @b'

  const second = {
    kind: 'user' as const,
    start: 3,
    end: 5,
    raw: '@b',
    name: 'b'
  }

  const input = {
    candidates: [{ ...second, start: 0, end: 2, raw: '@a', name: 'a' }, second]
  }

  const seen: string[] = []

  const output = bindCandidates(source, input.candidates).apply(
    (_kind, name) => {
      seen.push(name)
      second.name = 'changed'
      second.end = 1000
      input.candidates.length = 1
      return id
    }
  )

  expect(seen).toEqual(['a', 'b'])

  expect(output).toBe(
    '!{"type":"user","raw":"@a","id":"00000000-0000-0000-0000-000000000001"} !{"type":"user","raw":"@b","id":"00000000-0000-0000-0000-000000000001"}'
  )
})
