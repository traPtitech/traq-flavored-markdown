import { DocumentSchema, documentLimits } from '@traq-flavored-markdown/core'
import { ByteBudget } from '@traq-flavored-markdown/core/validation'
import { expect, test } from 'bun:test'

import { header, magic } from '../../src/generated/frame.js'
import { readReply, writeDocument } from '../../src/runtime/binary/document.js'
import {
  Reader,
  compileLayout,
  invalid
} from '../../src/runtime/binary/fields.js'

test('arrays of empty records consume element budget even with zero encoded width', () => {
  const codec = compileLayout([['empty', { array: { object: [] } }]]).kinds[0]!
    .codec
  const budget = new ByteBudget(3, invalid)
  const reader = new Reader(Uint8Array.of(3), budget)
  expect(codec.read(reader)).toEqual([{}, {}, {}])
  reader.finish()
  expect(budget.remaining).toBe(0)
  expect(() => codec.read(new Reader(Uint8Array.of(1), budget))).toThrow(/TFMB/)
})

test('source-backed strings consume their UTF-8 length in both directions', () => {
  const kind = 'example.text'
  const layout = compileLayout([[kind, { object: [['value', 'string']] }]], {
    kind,
    field: 'value'
  })
  const source = '猫'
  const document = new DocumentSchema().withUnknownNodes().createDocument({
    source,
    children: [{ kind, span: { start: 0, end: 3 }, data: { value: source } }]
  })
  const limits = { ...documentLimits, inputBytes: 128, payloadBytes: 3 }
  const tooSmall = { ...limits, payloadBytes: 2 }
  const bytes = writeDocument(document, layout, limits)

  expect(header.payload(new DataView(bytes.buffer))).toBe(0)
  expect(readReply(bytes, layout, source, limits)).toMatchObject({
    ok: { source }
  })
  expect(() => readReply(bytes, layout, source, tooSmall)).toThrow(/TFMB/)
  expect(() => writeDocument(document, layout, tooSmall)).toThrow(
    /payload byte limit/
  )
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
