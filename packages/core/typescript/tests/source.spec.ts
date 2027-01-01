import { expect, test } from 'bun:test'

import sourceFixtures from '../../../../tests/fixtures/source-spans.json' with { type: 'json' }
import type { Node } from '../src/ast.js'
import { createDocument } from '../src/document.js'
import type { NodeInput } from '../src/document/input.js'
import { SourceEditError } from '../src/errors.js'
import { createDocumentSchema } from '../src/schema.js'
import { SourceText } from '../src/source.js'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

test('UTF-8 and UTF-16 offsets roundtrip scalar boundaries and preserve original spelling', () => {
  const source = new SourceText('\uFEFF猫😀\r\n\0é')

  const boundaries: [number, number][] = [
    [0, 0],
    [3, 1],
    [6, 2],
    [10, 4],
    [11, 5],
    [12, 6],
    [13, 7],
    [14, 8],
    [16, 9]
  ]

  for (const [byte, unit] of boundaries) {
    expect(source.utf16Offset(byte)).toBe(unit)
    expect(source.byteOffset(unit)).toBe(byte)
  }

  for (const byte of [-1, 1, 7, 15, 17, NaN, 0.5]) {
    expect(() => source.utf16Offset(byte)).toThrow()
  }

  for (const unit of [-1, 3, 10, NaN, 0.5]) {
    expect(() => source.byteOffset(unit)).toThrow()
  }

  expect(new SourceText('').byteOffset(0)).toBe(0)
  expect(new SourceText('').utf16Offset(0)).toBe(0)
})

test('ASCII offsets preserve all boundaries and source byte ownership', () => {
  const source = new SourceText('abc\r\n\0')
  source.bytes().fill(0)
  expect(source.slice({ start: 1, end: 4 })).toBe('bc\r')

  for (let offset = 0; offset <= source.byteLength; offset++) {
    expect(source.utf16Offset(offset)).toBe(offset)
    expect(source.byteOffset(offset)).toBe(offset)
  }

  for (const offset of [-1, 0.5, 7, NaN]) {
    expect(source.isBoundary(offset)).toBe(false)
    expect(() => source.utf16Offset(offset)).toThrow()
    expect(() => source.byteOffset(offset)).toThrow()
  }
})

test.each([65535, 65536, 65537, 131072])(
  'offsets retain interior and final positions at %i bytes',
  length => {
    const source = new SourceText('😀' + 'a'.repeat(length - 4))
    expect(source.utf16Offset(length - 1)).toBe(length - 3)
    expect(source.byteOffset(length - 3)).toBe(length - 1)
    expect(source.utf16Offset(length)).toBe(length - 2)
    expect(source.byteOffset(length - 2)).toBe(length)
    expect(() => source.utf16Offset(3)).toThrow()
    expect(() => source.byteOffset(1)).toThrow()
  }
)

test('offset conversions use private tables even when a subclass defines offsets', () => {
  class ExtendedSource extends SourceText {
    offsets() {
      throw new Error('Unexpected call to subclass offsets')
    }
  }

  const source = new ExtendedSource('猫😀')
  expect(source.utf16Offset(3)).toBe(1)
  expect(source.byteOffset(3)).toBe(7)
})

test('source operations follow the shared cross-language byte contract', () => {
  for (const fixture of sourceFixtures) {
    const source = new SourceText(fixture.source)

    for (const slice of fixture.slices) {
      expect(source.slice(slice), fixture.name).toBe(slice.text)
    }

    for (const span of fixture.invalidSpans) {
      expect(() => source.slice(span), fixture.name).toThrow(
        expect.objectContaining({
          code: 'invalid_document',
          path: '$.span',
          span
        })
      )

      expect(
        () =>
          source.replace([
            { span: { start: 0, end: 0 }, text: 'prefix' },
            { span, text: '' }
          ]),
        fixture.name
      ).toThrow(
        expect.objectContaining({ code: 'invalid_edit', index: 1, span })
      )
    }

    expect(
      source.replace(
        fixture.edits.map(({ start, end, text }) => ({
          span: { start, end },
          text
        }))
      ),
      fixture.name
    ).toBe(fixture.expected)
  }
})

test('source byte slicing and edits preserve BOM, Unicode, NUL and line endings', () => {
  const source = new SourceText('\uFEFF猫\r\n\0x\uFEFF')
  expect(source.slice({ start: 0, end: source.byteLength })).toBe(source.text)
  expect(source.slice({ start: 0, end: 3 })).toBe('\uFEFF')
  expect(source.slice({ start: 3, end: 6 })).toBe('猫')
  expect(source.slice({ start: 10, end: 13 })).toBe('\uFEFF')
  expect(source.replace([])).toBe(source.text)

  expect(source.replace([{ span: { start: 3, end: 6 }, text: '犬' }])).toBe(
    '\uFEFF犬\r\n\0x\uFEFF'
  )

  const bytes = source.bytes()
  bytes.fill(0)
  expect(source.slice({ start: 0, end: 3 })).toBe('\uFEFF')
})

test('source operations reject invalid UTF-8 boundaries and conflicting edits', () => {
  const source = new SourceText('猫x')

  for (const span of [
    { start: -1, end: 1 },
    { start: 1, end: 3 },
    { start: 0, end: 2 },
    { start: 0, end: 5 },
    { start: 3, end: 0 },
    { start: NaN, end: 0 }
  ]) {
    expect(() => source.slice(span)).toThrow(/span/)
  }

  expect(() => new SourceText('\uD800')).toThrow(/unpaired surrogate/)

  expect(() =>
    source.replace([
      { span: { start: 0, end: 4 }, text: 'one' },
      { span: { start: 3, end: 4 }, text: 'two' }
    ])
  ).toThrow(/Overlapping or unordered/)
})

test('edit diagnostics retain the failing index and byte span across mutations', () => {
  const source = new SourceText('猫x')

  for (const [span, text, code] of [
    [{ start: 1, end: 3 }, '', 'invalid_edit'],
    [{ start: 0, end: 3 }, '', 'invalid_edit'],
    [{ start: 3, end: 4 }, '\ud800', 'invalid_utf8']
  ] as const) {
    let failure: unknown
    const original = { ...span }

    try {
      source.replace([
        { span: { start: 0, end: 3 }, text: '犬' },
        { span: original, text }
      ])
    } catch (error) {
      failure = error
    }

    Object.assign(original, { start: 99 })
    expect(failure).toBeInstanceOf(SourceEditError)
    expect(failure).toMatchObject({
      code,
      operation: 'replace',
      index: 1,
      span
    })
    expect(source.text).toBe('猫x')
  }
})

test('document contexts own snapshots without freezing or trusting mutable caller nodes', () => {
  const node = {
    kind: 'custom',
    span: { start: 0, end: 3 },
    children: [],
    data: { label: '猫' }
  }

  const original = { source: '猫', children: [node] }
  const context = createDocument({ input: original, schema: opaqueSchema })
  const snapshot = context.resolveNode(node)
  node.data.label = 'changed'
  node.span.end = 0
  original.source = 'x'
  original.children.length = 0
  expect(snapshot.data).toEqual({ label: '猫' })
  expect(context.source.slice(snapshot.span)).toBe('猫')
  expect(context.children).toHaveLength(1)
  expect(Object.isFrozen(node)).toBe(false)
  expect(Object.isFrozen(snapshot.data)).toBe(true)
  expect(() => context.resolveNode({ ...node })).toThrow(/does not belong/)
})

test('walking rejects malformed roots after yielding earlier nodes', () => {
  const first: NodeInput = {
    children: [],
    kind: 'custom',
    span: { start: 0, end: 1 },
    data: {}
  }
  const last: NodeInput = {
    children: [],
    kind: 'custom',
    span: { start: 1, end: 2 },
    data: {}
  }
  const context = createDocument({
    input: { source: 'ab', children: [first, last] },
    schema: opaqueSchema
  })
  const a = context.resolveNode(first)
  const b = context.resolveNode(last)
  const sparse = new Array<Node>(3)
  sparse[0] = a
  sparse[2] = b

  for (const roots of [[a, null, b], [a, undefined, b], sparse]) {
    const walk = context.walk(roots as Node[])
    expect(walk.next().value).toBe(a)
    expect(() => walk.next()).toThrow(
      new TypeError('Node does not belong to this document')
    )
  }
})

test('document context validates the whole tree before a consumer can traverse it', () => {
  const children: NodeInput[] = []
  const node: NodeInput = {
    kind: 'custom',
    span: { start: 0, end: 0 },
    data: {},
    children
  }

  children.push(node)

  expect(() =>
    createDocument({
      input: { source: '', children: [node] },
      schema: opaqueSchema
    })
  ).toThrow(/tree/)

  expect(() =>
    createDocument({ input: {} as never, schema: opaqueSchema })
  ).toThrow(/source/)

  expect(() =>
    createDocument({
      input: { source: '', children: [{}] } as never,
      schema: opaqueSchema
    })
  ).toThrow(/node/)

  expect(() =>
    createDocument({
      input: {
        source: 'ab',
        children: [
          { kind: 'custom', span: { start: 0, end: 2 }, data: {} },
          { kind: 'custom', span: { start: 1, end: 2 }, data: {} }
        ]
      },
      schema: opaqueSchema
    })
  ).toThrow(/span/)
})
