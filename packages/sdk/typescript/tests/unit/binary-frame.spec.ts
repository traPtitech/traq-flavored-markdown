import { expect, test } from 'bun:test'

import { header, magic } from '../../src/generated/frame.js'
import { readReply } from '../../src/runtime/binary/document.js'
import { Reader, compileLayout } from '../../src/runtime/binary/fields.js'

test('arrays of empty records consume element budget even with zero encoded width', () => {
  const codec = compileLayout([['empty', { array: { object: [] } }]]).kinds[0]!
    .codec
  const budget = { remaining: 3 }
  const reader = new Reader(Uint8Array.of(3), budget)
  expect(codec.read(reader)).toEqual([{}, {}, {}])
  reader.finish()
  expect(budget.remaining).toBe(0)
  expect(() => codec.read(new Reader(Uint8Array.of(1), budget))).toThrow(/TFMB/)
})

test('an embedded original must match the requested Markdown even at equal length', () => {
  const bytes = new Uint8Array(header.size + 1)
  const view = new DataView(bytes.buffer)
  header.setMagic(view, magic)
  header.setSource(view, 1)
  bytes[header.size] = 120
  const layout = compileLayout([])
  expect(readReply(bytes, layout, 'x')).toMatchObject({ ok: { source: 'x' } })
  expect(() => readReply(bytes, layout, 'y')).toThrow(/TFMB/)
})
