import {
  createDocumentSchema,
  documentLimits
} from '@traq-flavored-markdown/core'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import { ByteBudget } from '@traq-flavored-markdown/core/validation'
import { expect, test } from 'bun:test'

import layouts from '../../../../../tests/fixtures/tfmb-layout.json' with { type: 'json' }
import { header, magic, reply, replyMagic } from '../../src/generated/frame.js'
import {
  readDocument,
  writeDocument
} from '../../src/runtime/binary/document.js'
import {
  Reader,
  Writer,
  compileLayout,
  invalid
} from '../../src/runtime/binary/fields.js'
import { readReply } from '../../src/runtime/binary/reply.js'

test.each(layouts)('TFMB layout: $name', ({ layout, sourceText, valid }) => {
  const compile = () => compileLayout(layout, sourceText)

  if (valid) expect(compile).not.toThrow()
  else expect(compile).toThrow(/TFMB/)
})

test('the root field counts toward the 32-level layout limit', () => {
  let shape: unknown = 'string'

  for (let depth = 1; depth < 32; depth++) shape = { array: shape }

  expect(() => compileLayout([['node', shape]])).not.toThrow()
  expect(() => compileLayout([['node', { array: shape }]])).toThrow(/TFMB/)
})

test('choice indices follow layout order and tags come from the shared literal field', () => {
  for (const name of ['type', 'kind']) {
    const choice = [
      { object: [[name, { literal: 'plain' }]] },
      {
        object: [
          ['flag', 'boolean'],
          [name, { literal: 'active' }]
        ]
      }
    ]
    const { codec } = compileLayout([['style', { choice }]]).kinds[0]!
    const writer = new Writer(0, 32, new ByteBudget(32, invalid))
    const value = { [name]: 'active', flag: true }
    codec.write(writer, value)

    const bytes = writer.bytes.slice(0, writer.offset)
    expect(bytes).toEqual(Uint8Array.of(1, 1))
    expect(codec.read(new Reader(bytes))).toEqual(value)
    expect(() => codec.read(new Reader(Uint8Array.of(2)))).toThrow(/TFMB/)
    expect(() => codec.write(writer, { [name]: 'unknown' })).toThrow(/TFMB/)
  }
})

test('choice branches each need a unique tag in the same single literal field', () => {
  const plain = { object: [['kind', { literal: 'plain' }]] }

  for (const choice of [
    [],
    [{ literal: 'plain' }],
    [{ object: [['kind', 'string']] }],
    [{ object: [['kind', { literal: '' }]] }],
    [
      {
        object: [
          ['kind', { literal: 'a' }],
          ['kind', 'string']
        ]
      }
    ],
    [
      {
        object: [
          ['kind', { literal: 'a' }],
          ['type', { literal: 'b' }]
        ]
      }
    ],
    [plain, { object: [['type', { literal: 'active' }]] }],
    [plain, plain],
    [{ object: [['nested', plain]] }]
  ]) {
    expect(() => compileLayout([['style', { choice }]])).toThrow(/TFMB/)
  }
})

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
  const document = createDocument({
    schema: createDocumentSchema().withUnknownNodes(),
    input: {
      source,
      children: [{ kind, span: { start: 0, end: 3 }, data: { value: source } }]
    }
  })
  const limits = { ...documentLimits, inputBytes: 128, payloadBytes: 3 }
  const tooSmall = { ...limits, payloadBytes: 2 }
  const bytes = writeDocument(document, layout, limits)

  expect(header.payload(new DataView(bytes.buffer))).toBe(0)
  expect(readDocument(bytes, layout, source, limits)).toMatchObject({
    source
  })
  expect(() => readDocument(bytes, layout, source, tooSmall)).toThrow(/TFMB/)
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
  expect(readDocument(bytes, layout, 'x')).toMatchObject({ source: 'x' })
  expect(() => readDocument(bytes, layout, 'y')).toThrow(/TFMB/)
})

function composite(document: Uint8Array, syntax: number[], json: string) {
  const results = new TextEncoder().encode(json)
  const bytes = new Uint8Array(
    reply.size + document.length + syntax.length + results.length
  )
  const view = new DataView(bytes.buffer)

  reply.setMagic(view, replyMagic)
  reply.setDocument(view, document.length)
  reply.setSyntax(view, syntax.length)
  reply.setResults(view, results.length)
  bytes.set(document, reply.size)
  bytes.set(syntax, reply.size + document.length)
  bytes.set(results, bytes.length - results.length)

  return bytes
}

test('a TFMR reply separates the document, syntax and projected values', () => {
  const layout = compileLayout([])
  const empty = new Uint8Array()
  const doc = new Uint8Array(header.size)
  header.setMagic(new DataView(doc.buffer), magic)
  const read = (bytes: Uint8Array) =>
    readReply(bytes, layout, '', documentLimits)
  const result = read(composite(doc, [0], '["猫", 3]'))

  expect(result.document?.source).toBe('')
  expect(result.syntax).toEqual({ nodes: [], detached: [] })
  expect(result.results).toEqual(['猫', 3])
  expect(read(composite(doc, [0], '')).results).toBeUndefined()
  expect(read(composite(doc, [], '[]')).syntax).toBeUndefined()
  expect(read(composite(empty, [], '[true]')).document).toBeUndefined()

  for (const invalid of [
    composite(empty, [], ''),
    composite(doc, [], ''),
    composite(empty, [0], '[]'),
    composite(doc, [0, 0], '[]'),
    composite(doc, [], '{}'),
    composite(doc, [], 'null'),
    composite(doc, [], '[]').subarray(0, -1),
    composite(doc, [], '[]').subarray(0, 14),
    composite(composite(doc, [0], ''), [0], '')
  ]) {
    expect(() => read(invalid)).toThrow()
  }

  const overrun = composite(doc, [0], '["x"]')
  reply.setDocument(new DataView(overrun.buffer), 0xffffffff)
  expect(() => read(overrun)).toThrow(/TFMR/)
})
