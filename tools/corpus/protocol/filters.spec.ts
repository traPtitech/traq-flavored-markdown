import { expect, test } from 'bun:test'

import {
  decodeFilterDictionary,
  encodeFilterMasks,
  filterCombinations,
  filterResultBit,
  validFilterMasks
} from './filters.ts'

test('the dictionary preserves every combination and the original row order', () => {
  const maximum = (1n << BigInt(filterCombinations.length)) - 1n
  const combinations = filterCombinations.map(filterResultBit)
  const values = [0n, maximum, ...combinations, maximum, ...combinations, 0n]
  const index = encodeFilterMasks(values)
  const dictionary = decodeFilterDictionary(index)

  expect(combinations).toHaveLength(127)
  expect(validFilterMasks(encodeFilterMasks([]), 0)).toBe(true)
  expect(validFilterMasks(index, values.length)).toBe(true)
  expect(dictionary).toHaveLength(129)
  expect(index.rows.map(id => dictionary[id])).toEqual(values)
})

test('filter indexes reject invalid masks, references and row counts', () => {
  const index = encodeFilterMasks([0n, 1n])

  for (const invalid of [
    '',
    'g',
    'A',
    '\n',
    '0'.repeat(33),
    (1n << 127n).toString(16)
  ]) {
    expect(validFilterMasks({ ...index, masks: ['0', invalid] }, 2)).toBe(false)
  }

  for (const rows of [[0, 2], [-1, 0], [0, 0.5], [1], [0, 1, 0]]) {
    expect(validFilterMasks({ ...index, rows }, 2)).toBe(false)
  }

  expect(validFilterMasks({ masks: [], rows: [0] }, 1)).toBe(false)
  expect(validFilterMasks({ masks: ['0'], rows: [] }, 0)).toBe(false)
})
