import {
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import {
  ByteBudget,
  arrayOf,
  nullable,
  oneOf,
  recordOf,
  string,
  taggedUnion
} from '@traq-flavored-markdown/core/validation'
import { expect, test } from 'bun:test'

import cases from '../../../../../tests/fixtures/contract-bindings.json' with { type: 'json' }
import exported from '../../../../../tests/fixtures/contract-schema.json' with { type: 'json' }
import layouts from '../../../../../tests/fixtures/tfmb-layout.json' with { type: 'json' }
import {
  header,
  magic,
  record,
  reply,
  replyMagic
} from '../../src/generated/frame.js'
import {
  readDocument,
  writeDocument
} from '../../src/runtime/binary/document.js'
import { Reader, Writer, invalid } from '../../src/runtime/binary/io.js'
import { compileLayout } from '../../src/runtime/binary/layout.js'
import { readReply } from '../../src/runtime/binary/reply.js'
import { createRequestCodecs } from '../../src/runtime/operation-codecs.js'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

test('a runtime shares a lazy frame between the input and its validated view', () => {
  const schema = createDocumentSchema().withUnknownNodes()
  const limits = {
    ...documentLimits,
    inputBytes: 256,
    outputBytes: 256,
    memoryBytes: 65536
  }
  const layout = compileLayout([['text', 'string']])
  const codecs = () =>
    createRequestCodecs(schema, { limits, layout }, documentLimits)
  const first = codecs()
  const input = createDocument({
    input: {
      source: 'ab',
      children: [{ kind: 'text', span: { start: 0, end: 2 }, data: 'ab' }]
    },
    schema: opaqueSchema
  })

  const view = first.validateDocument(input)
  expect(view).not.toBe(input)
  expect(first.validateDocument(input)).toBe(view)
  const frame = first.encode('document', view)
  expect(first.encode('document', input)).toBe(frame)
  expect(codecs().encode('document', input)).not.toBe(frame)

  const hostOnly = createDocument({
    input: {
      source: 'ab',
      children: [{ kind: 'unknown', span: { start: 0, end: 2 }, data: 'ab' }]
    },
    schema: opaqueSchema
  })
  const validated = first.validateDocument(hostOnly)
  expect(() => first.encode('document', validated)).toThrow(
    expect.objectContaining({ code: 'invalid_document' })
  )
})

test('the exported layout carries shared settings values across TFMB frames', () => {
  const layout = compileLayout(exported.document.payloadLayout)
  const limits = { inputBytes: 4096, payloadBytes: 4096 }

  for (const { name, input, expected, tfmb } of cases) {
    if (!tfmb) continue

    const bytes = Uint8Array.from(tfmb)
    const flat = readDocument(bytes, layout, 'x')
    expect(
      flat.records.map(row => row.node.data),
      name
    ).toEqual([expected ?? input])

    // The layout transports values. Generated node validators enforce the schema bounds.
    if (expected === null) continue

    const document = createDocument({ input: flat, schema: opaqueSchema })
    expect(writeDocument(document, layout, limits), name).toEqual(bytes)
  }
})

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

test('field compilation captures the declared operation once', () => {
  let reads = 0
  const shape = {
    get literal() {
      return ++reads === 1 ? 'first' : 42
    }
  }

  const { codec } = compileLayout([['node', shape]]).kinds[0]!
  expect(codec.read(new Reader(new Uint8Array()))).toBe('first')
  expect(reads).toBe(1)

  const inherited = Object.assign(Object.create({ literal: 'ignored' }), {
    unknown: true
  })
  expect(() => compileLayout([['node', inherited]])).toThrow(/TFMB/)
})

test('variant indices preserve declaration order and reject unknown values', () => {
  const variants = ['red', 'blue', 'green']
  const { codec } = compileLayout([['color', { variants }]]).kinds[0]!
  variants.reverse()
  const writer = new Writer(0, 32, new ByteBudget(32, invalid))

  codec.write(writer, 'green')
  expect(writer.bytes.slice(0, writer.offset)).toEqual(Uint8Array.of(2))
  expect(codec.read(new Reader(Uint8Array.of(0)))).toBe('red')
  expect(() => codec.write(writer, 'unknown')).toThrow(/TFMB/)
  expect(() =>
    compileLayout([['color', { variants: ['red', 'red'] }]])
  ).toThrow(/TFMB/)
})

test('choice indices follow layout order and tags come from the shared literal field', () => {
  for (const name of ['type', 'kind', '__proto__', 'constructor', 'toString']) {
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

test('record fields are own properties even when their names are inherited', () => {
  const { codec } = compileLayout([
    ['node', { object: [['__proto__', { object: [['id', 'uint']] }]] }]
  ]).kinds[0]!
  const value = codec.read(new Reader(Uint8Array.of(7))) as object
  expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
  expect(Object.hasOwn(value, '__proto__')).toBe(true)
  expect(value).toEqual({ ['__proto__']: { id: 7 } })

  const writer = new Writer(0, 32, new ByteBudget(32, invalid))
  codec.write(writer, value)
  expect(writer.bytes.slice(0, writer.offset)).toEqual(Uint8Array.of(7))
  expect(() => codec.write(writer, { __proto__: { id: 7 }, other: 1 })).toThrow(
    /TFMB/
  )
})

test('document writes preserve earlier records across buffer growth and exact byte limits', () => {
  const layout = compileLayout([['text', 'string']])
  const source = '\uFEFF猫😀'
  const input = {
    source,
    children: [
      { kind: 'text', span: { start: 0, end: 3 }, data: '' },
      { kind: 'text', span: { start: 3, end: 6 }, data: '猫'.repeat(150) },
      { kind: 'text', span: { start: 6, end: 10 }, data: '😀'.repeat(300) }
    ]
  }

  const document = createDocument({ input, schema: opaqueSchema })
  const limits = { inputBytes: 4096, payloadBytes: 1650 }
  const frame = writeDocument(document, layout, limits)
  const decoded = readDocument(frame, layout, source)

  expect(decoded.records.map(row => row.node)).toEqual(input.children)
  expect(decoded.source).toBe(source)
  expect(frame.buffer.byteLength).toBe(frame.length)

  const exact = { ...limits, inputBytes: frame.length }
  expect(writeDocument(document, layout, exact)).toEqual(frame)
  expect(() =>
    writeDocument(document, layout, { ...limits, inputBytes: frame.length - 1 })
  ).toThrow(/input_bytes/)
  expect(() =>
    writeDocument(document, layout, {
      ...limits,
      payloadBytes: limits.payloadBytes - 1
    })
  ).toThrow(/payload byte limit/)
})

test('each record consumes exactly its payload inside a sliced frame', () => {
  const layout = compileLayout([
    ['flag', 'boolean'],
    ['number', 'float'],
    ['text', 'string']
  ])
  const input = {
    source: '',
    children: [
      { kind: 'flag', data: true, span: { start: 0, end: 0 } },
      { kind: 'number', data: -2.5, span: { start: 0, end: 0 } },
      { kind: 'text', data: 'abc', span: { start: 0, end: 0 } }
    ]
  }

  const document = createDocument({ input, schema: opaqueSchema })
  const encoded = writeDocument(document, layout, {
    inputBytes: 512,
    payloadBytes: 64
  })
  const frame = new Uint8Array(encoded.length + 4).subarray(2, -2)
  frame.set(encoded)

  const decode = () => readDocument(frame, layout, input.source)
  expect(decode().records.map(row => row.node)).toEqual(input.children)

  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)

  for (const [index, offset] of [
    [0, 1],
    [1, 0],
    [1, 2],
    [2, 8],
    [2, 10],
    [2, 14]
  ] as const) {
    frame.set(encoded)
    record.setOffset(view, offset, header.size + index * record.size)
    expect(decode).toThrow(/TFMB/)
  }
})

test('TFMB floats use little-endian finite doubles', () => {
  const { codec } = compileLayout([['number', 'float']]).kinds[0]!
  const writer = new Writer(0, 8, new ByteBudget(8, invalid))
  codec.write(writer, -1.5)
  expect(writer.bytes).toEqual(Uint8Array.of(0, 0, 0, 0, 0, 0, 248, 191))
  expect(codec.read(new Reader(writer.bytes))).toBe(-1.5)

  for (const value of [NaN, Infinity, -Infinity]) {
    const bytes = new Uint8Array(8)
    new DataView(bytes.buffer).setFloat64(0, value, true)
    expect(() => codec.read(new Reader(bytes))).toThrow(/TFMB/)
    expect(() => codec.write(writer, value)).toThrow(/TFMB/)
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

test('encoding identifies the failing nested node and preserves codec errors', () => {
  const span = { start: 0, end: 1 }
  const text = { kind: 'text', data: 'a', span }
  const document = createDocument({
    schema: createDocumentSchema().withUnknownNodes(),
    input: {
      source: 'ab',
      children: [
        { ...text, span: { start: 0, end: 0 } },
        {
          ...text,
          span: { start: 0, end: 2 },
          children: [
            text,
            { kind: 'other', data: false, span: { start: 1, end: 2 } }
          ]
        }
      ]
    }
  })
  const limits = { inputBytes: 512, payloadBytes: 128 }
  const location = {
    nodePath: [1, 1],
    span: { start: 1, end: 2 },
    code: 'invalid_document'
  }
  const unknown = compileLayout([['text', 'string']])
  const mismatch = compileLayout([
    ['text', 'string'],
    ['other', 'string']
  ])

  expect(() => writeDocument(document, unknown, limits)).toThrow(
    expect.objectContaining({
      ...location,
      path: '$.children[1].children[1].kind'
    })
  )

  expect(() => writeDocument(document, mismatch, limits)).toThrow(
    expect.objectContaining({
      ...location,
      path: '$.children[1].children[1].data',
      cause: expect.any(TypeError)
    })
  )
})

test('frame header and source overflow report the same input budget', () => {
  const document = createDocument({
    schema: createDocumentSchema(),
    input: { source: 'a', children: [] }
  })

  for (const inputBytes of [header.size - 1, header.size]) {
    expect(() =>
      writeDocument(document, compileLayout([]), {
        inputBytes,
        payloadBytes: 0
      })
    ).toThrow(
      expect.objectContaining({
        code: 'resource_limit',
        resource: 'input_bytes',
        limit: inputBytes
      })
    )
  }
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

test('binary payloads transfer immutable data while keeping schema validation', () => {
  const layout = compileLayout([['note', { object: [['label', 'string']] }]])
  const schema = createDocumentSchema({
    definitions: [defineNode({ kind: 'note', data: () => false })]
  })
  const span = { start: 0, end: 1 }
  const input = {
    source: 'a',
    children: [{ kind: 'note', data: { label: 'test' }, span }]
  }
  const doc = createDocument({ input, schema: opaqueSchema })
  const frame = writeDocument(doc, layout, { inputBytes: 128, payloadBytes: 4 })
  const flat = readDocument(frame, layout, input.source)
  const owned = createDocument({ input: flat, schema: opaqueSchema })

  expect(owned.nodeAt(0).data).toBe(flat.records[0]!.node.data)
  expect(Object.isFrozen(owned.nodeAt(0).data)).toBe(true)
  expect(() => createDocument({ input: flat, schema })).toThrow(
    expect.objectContaining({ path: '$.children[0].data', nodePath: [0], span })
  )
})

test('typed JSON and TFMB share dynamic byte costs across schema changes', () => {
  const schema = createDocumentSchema({
    definitions: [
      defineNode({
        kind: 'note',
        data: {
          style: taggedUnion('type', [
            ['named', recordOf({ type: oneOf('named'), value: string })],
            ['preset', recordOf({ type: oneOf('preset'), value: oneOf('猫') })]
          ]),
          flags: arrayOf(nullable(oneOf('猫', 'green')))
        }
      })
    ]
  })
  const layout = compileLayout([
    [
      'note',
      {
        object: [
          [
            'style',
            {
              choice: [
                {
                  object: [
                    ['type', { literal: 'named' }],
                    ['value', 'string']
                  ]
                },
                {
                  object: [
                    ['type', { literal: 'preset' }],
                    ['value', { variants: ['猫'] }]
                  ]
                }
              ]
            }
          ],
          ['flags', { array: { nullable: { variants: ['猫', 'green'] } } }]
        ]
      }
    ]
  ])
  const span = { start: 0, end: 0 }
  const input = {
    source: '',
    children: ['named', 'preset'].map(type => ({
      kind: 'note',
      span,
      data: { style: { type, value: '猫' }, flags: ['green', null, '猫'] }
    }))
  }
  // Six list slots and one dynamic UTF-8 string. Identical enum values are fixed.
  const limits = { ...documentLimits, payloadBytes: 9 }
  const reduced = { ...limits, payloadBytes: 8 }
  const plain = createDocument({ input, schema, limits })
  const frame = writeDocument(plain, layout, {
    inputBytes: 256,
    payloadBytes: 9
  })
  const flat = readDocument(frame, layout, '', limits)
  const decoded = createDocument({ input: flat, schema, limits })
  expect(decoded.children).toEqual(plain.children)
  expect(flat.records[0]!.node.data).toBe(decoded.nodeAt(0).data)

  for (const source of [input, flat]) {
    expect(() =>
      createDocument({ input: source, schema, limits: reduced })
    ).toThrow(
      expect.objectContaining({
        resource: 'payload_bytes',
        nodePath: [1],
        path: '$.children[1].data["flags"]'
      })
    )
    expect(() =>
      createDocument({ input: source, schema: opaqueSchema, limits })
    ).toThrow(/payload byte limit/)
  }

  for (const doc of [plain, decoded]) {
    expect(() => doc.withSchema(schema, reduced)).toThrow(
      expect.objectContaining({ actual: 9 })
    )
    expect(() => doc.withSchema(opaqueSchema, limits)).toThrow(
      expect.objectContaining({ actual: 39 })
    )
    const raw = doc.withSchema(opaqueSchema)
    expect(raw.withSchema(schema, limits).nodeAt(0)).toBe(doc.nodeAt(0))
  }
})
