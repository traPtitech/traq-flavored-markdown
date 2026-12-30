import {
  type Document,
  createDocumentSchema,
  defineNode
} from '@traq-flavored-markdown/core'
import {
  Document as RuntimeDocument,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import {
  boolean,
  fields,
  string
} from '@traq-flavored-markdown/core/validation'
import { expect, expectTypeOf, test } from 'bun:test'

test('field declarations own validators and infer independent typed views', () => {
  const fields = { label: string }
  const badge = defineNode({
    kind: 'app.badge',
    data: fields,
    structure: { role: 'inline', children: 'leaf' }
  })

  fields.label = (_value): _value is string => {
    throw new Error('The caller replaced a validator')
  }

  expect(badge.structure.children).toEqual({ kind: 'leaf' })
  expect(badge.validateData({ label: 'A' })).toBe(true)
  expect(badge.validateData({ label: 1 })).toBe(false)
  expect(badge.validateData({ label: 'A', extra: true })).toBe(false)
  expect(badge.validateData(Object.create({ label: 'A' }))).toBe(false)

  const flag = defineNode({ kind: 'app.flag', data: { enabled: boolean } })
  const base = createDocumentSchema({ definitions: [flag] })
  const extended = base.extend({ definitions: [badge] })
  const both = createDocumentSchema({ definitions: [flag, badge] })
  const fromEmpty = createDocumentSchema().extend({
    definitions: [flag, badge]
  })
  const input = {
    source: 'A',
    children: [
      { kind: badge.kind, span: { start: 0, end: 1 }, data: { label: 'A' } }
    ]
  }

  const document = createDocument({ input, schema: base.withUnknownNodes() })
  const checked = document.withSchema(extended)
  const node = checked.nodeAt(0)

  expectTypeOf(checked).toEqualTypeOf<
    Document<
      | { kind: 'app.flag'; data: { enabled: boolean } }
      | { kind: 'app.badge'; data: { label: string } }
    >
  >()
  expectTypeOf(both).toEqualTypeOf(extended)
  expectTypeOf(fromEmpty).toEqualTypeOf(extended)
  expect(document.hasDefinition(badge)).toBe(false)
  expect(checked.hasDefinition(badge)).toBe(true)
  expect(document.nodeAt(0)).toBe(node)
  expect(() => checked.withSchema(base)).toThrow(/Unknown node kind/)
})

test('field declarations reject missing validators at definition time', () => {
  expect(() =>
    defineNode({
      kind: 'app.badge',
      // @ts-expect-error Malformed field declarations can enter from JavaScript.
      data: { label: 'string' }
    })
  ).toThrow(/validator/)

  const hidden = { label: string }
  Object.defineProperty(hidden, 'label', { enumerable: false })
  expect(() => defineNode({ kind: 'app.badge', data: hidden })).toThrow(
    /validator/
  )
  expect(() =>
    defineNode({ kind: 'app.badge', data: { [Symbol()]: string } })
  ).toThrow(/validator/)
})

test('guards for record fields reject accessors without evaluating them', () => {
  let reads = 0
  const data = {
    get label() {
      reads++
      return 'A'
    }
  }

  const badge = defineNode({ kind: 'app.badge', data: { label: string } })
  const node = { kind: badge.kind, data }
  const schema = createDocumentSchema({ definitions: [badge] })

  expect(badge.is(node)).toBe(false)
  expect(schema.isKnownNode(node)).toBe(false)
  expect(fields(data, {}, { label: string })).toBe(false)
  expect(fields(data, {})).toBe(false)
  expect(fields(Object.create(data), {}, { label: string })).toBe(false)
  expect(reads).toBe(0)
})

test('custom runtimes retain syntax across repeated validation', () => {
  const markers = Object.freeze(['definition'])

  class RuntimeSyntax extends RuntimeDocument {
    get detachedMarkers() {
      return markers
    }

    syntaxFor() {
      return this.source.text
    }
  }

  const original = new RuntimeSyntax({
    source: 'abc',
    children: [{ kind: 'text', data: {}, span: { start: 0, end: 3 } }]
  })
  const first = original.withSchema(createDocumentSchema().withUnknownNodes())
  const second = first.withSchema(createDocumentSchema().withUnknownNodes())

  expect(second.detachedMarkers).toBe(markers)
  expect(second.syntaxFor(second.nodeAt(0))).toBe('abc')
  expectTypeOf(second.detachedMarkers).toEqualTypeOf<readonly string[]>()
})
