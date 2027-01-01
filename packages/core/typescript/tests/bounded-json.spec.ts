import { expect, test } from 'bun:test'

import { payloadRecordReader, readPayloadArray } from '../src/spi.js'
import {
  JsonBoundaryError,
  JsonSnapshot,
  encodeJson
} from '../src/validation.js'

test('wire encodings own independent budgets and return one complete value', () => {
  const limits = { bytes: 7, depth: 3 }
  expect(encodeJson({ a: 1 }, limits)).toBe('{"a":1}')

  expect(() => encodeJson({ value: 'too long' }, limits)).toThrow(
    JsonBoundaryError
  )

  expect(encodeJson({ b: 2 }, limits)).toBe('{"b":2}')
})

test('payload snapshots preserve cumulative budgets and own nested values', () => {
  const snapshots = new JsonSnapshot({ bytes: 5, depth: 3 })
  const input = { value: ['a'] }
  const value = snapshots.snapshot(input)
  input.value[0] = 'changed'
  expect(value).toEqual({ value: ['a'] })
  expect(Object.isFrozen(value)).toBe(true)
  expect(() => snapshots.snapshot('more')).toThrow(JsonBoundaryError)
})

test('bounded encoding roundtrips composed JSON data', () => {
  const values = [
    null,
    true,
    false,
    0,
    -1.5,
    '',
    '\0\r\n',
    '日😀',
    { optional: undefined, value: '\\"' }
  ]

  for (const left of values) {
    for (const right of values) {
      const value = { pair: [left, right] }
      const encoded = encodeJson(value, { bytes: 1024, depth: 8 })
      expect(JSON.parse(encoded)).toEqual(JSON.parse(JSON.stringify(value)))
    }
  }
})

test('codec payloads and plain JSON enforce identical budgets and paths', () => {
  const read = payloadRecordReader<string>([
    { name: 'text', read: value => value },
    { name: 'items', read: () => readPayloadArray(2, () => false) }
  ])
  const encoded = read('猫')
  const plain = { text: '猫', items: [false, false] }
  const exact = { bytes: 5, values: 7, depth: 2 }
  const snapshot = new JsonSnapshot(exact)
  expect(snapshot.snapshot(encoded)).toBe(encoded)
  expect(snapshot.byteLength).toBe(exact.bytes)
  expect(Object.isFrozen(encoded.items)).toBe(true)
  expect(() => snapshot.snapshot(encoded)).toThrow(JsonBoundaryError)
  expect(encodeJson(encoded, { bytes: 128, depth: 4 })).toBe(
    JSON.stringify(plain)
  )

  for (const key of ['bytes', 'values', 'depth'] as const) {
    const limits = { ...exact, [key]: exact[key] - 1 }

    const failure = (input: unknown) => {
      try {
        new JsonSnapshot(limits).snapshot(input, '$.data')
      } catch (error) {
        if (error instanceof JsonBoundaryError) {
          return [error.reason, error.path]
        }

        throw error
      }

      throw new Error('Expected a limit failure')
    }

    expect(failure(encoded)).toEqual(failure(plain))
  }
})

test('codec readers keep external children on the checked snapshot path', () => {
  const read = payloadRecordReader<unknown>([
    { name: 'field', read: value => value }
  ])
  const values = [1]
  const input = read(Object.freeze({ values }))
  const snapshots = new JsonSnapshot({ bytes: 128, depth: 6 })
  const copy = snapshots.snapshot(input)
  values.push(2)
  expect(copy).toEqual({ field: { values: [1] } })

  let calls = 0
  const accessor = Object.freeze({
    get value() {
      return ++calls
    }
  })

  for (const value of [accessor, NaN, '\ud800', undefined, () => 1]) {
    const nested = read(readPayloadArray(1, () => value))
    expect(() => snapshots.snapshot(nested)).toThrow(JsonBoundaryError)
  }

  expect(calls).toBe(0)
})
