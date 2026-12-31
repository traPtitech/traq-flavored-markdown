import {
  type Document,
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import {
  createDocument,
  createSyntaxProvider,
  hasSyntax,
  isDocument
} from '@traq-flavored-markdown/core/spi'
import {
  boolean,
  fields,
  oneOf,
  recordOf,
  string,
  taggedUnion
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

test('composed validators reject ambiguous fields and tags at declaration time', () => {
  let reads = 0
  const required = {
    get label() {
      reads++
      return string
    }
  }

  expect(() => recordOf(required)).toThrow(/validator/)
  expect(reads).toBe(0)
  expect(() => recordOf({ label: string }, { label: boolean })).toThrow(
    /Duplicate/
  )

  expect(() => recordOf({ '': string })).toThrow(/validator/)
  expect(() => taggedUnion('', [['item', string]])).toThrow(TypeError)
  expect(() => taggedUnion('type', [])).toThrow(TypeError)
  expect(() => taggedUnion('type', [['', string]])).toThrow(TypeError)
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
  const provider = createSyntaxProvider<string, string>()
  const other = createSyntaxProvider<string, string>()
  const nodes = ['abc']
  const detached = ['definition']
  const original = provider.create(
    {
      input: {
        source: 'abc',
        children: [{ kind: 'text', data: {}, span: { start: 0, end: 3 } }]
      },
      schema: createDocumentSchema().withUnknownNodes()
    },
    () => ({ nodes, detached })
  )

  nodes.length = 0
  detached.length = 0

  const first = original.withSchema(createDocumentSchema().withUnknownNodes())
  const second = first.withSchema(createDocumentSchema().withUnknownNodes())

  expect(provider.owns(second)).toBe(true)
  expect(other.owns(second)).toBe(false)
  expect(second.detachedMarkers).toBe(original.detachedMarkers)
  expect(second.detachedMarkers).toEqual(['definition'])
  expect(second.nodeAt(0)).toBe(original.nodeAt(0))
  expectTypeOf(second.syntaxFor(second.nodeAt(0))).toEqualTypeOf<
    string | undefined
  >()
  expect(second.syntaxFor(original.nodeAt(0))).toBe('abc')
  expectTypeOf(second.detachedMarkers).toEqualTypeOf<readonly string[]>()
})

test('syntax tables capture the values of frozen accessors once', () => {
  const provider = createSyntaxProvider<string, string>()
  const input = {
    source: 'a',
    children: [{ kind: 'text', data: {}, span: { start: 0, end: 1 } }]
  }
  const schema = createDocumentSchema().withUnknownNodes()
  let value = 'before'
  const table = Object.freeze(
    Object.defineProperty([''], 0, { get: () => value })
  )

  const document = provider.create({ input, schema }, () => ({
    nodes: table,
    detached: table
  }))

  value = 'after'
  const view = document.withSchema(createDocumentSchema().withUnknownNodes())
  expect(view.syntaxFor(document.nodeAt(0))).toBe('before')
  expect(view.detachedMarkers).toEqual(['before'])
  expect(view.detachedMarkers).toBe(document.detachedMarkers)
})

test('document identity requires owned storage even when the prototype is shared', () => {
  const schema = createDocumentSchema()
  const input = { source: '', children: [] }
  const doc = createDocument({ input, schema })
  expect(isDocument(doc)).toBe(true)
  expect(hasSyntax(doc)).toBe(false)
  expect(isDocument(Object.create(doc))).toBe(false)
  expect(isDocument(new Proxy(doc, {}))).toBe(false)
})

test('syntax providers require one entry per node', () => {
  const provider = createSyntaxProvider()
  const schema = createDocumentSchema()
  const input = { source: '', children: [] }

  expect(() =>
    provider.create({ input, schema }, () => ({ nodes: [null], detached: [] }))
  ).toThrow(/count/)
})

test('reusing an input node requires explicit resolution into the new snapshot', () => {
  const schema = createDocumentSchema().withUnknownNodes()
  const source = 'a'
  const first = createDocument({
    schema,
    input: {
      source,
      children: [{ kind: 'text', span: { start: 0, end: 1 }, data: {} }]
    }
  })
  const reused = first.nodeAt(0)
  const second = createSyntaxProvider<string>().create(
    {
      input: { source, children: [reused] },
      schema
    },
    () => ({ nodes: ['a'], detached: [] })
  )

  const owned = second.resolveNode(reused)
  expect(owned).not.toBe(reused)
  expect(second.syntaxFor(owned)).toBe('a')
  expect(() => second.syntaxFor(reused)).toThrow(/owned snapshot/)
  expect(() => second.parentOf(reused)).toThrow(/owned snapshot/)
  expect(() => [...second.walk([reused])]).toThrow(/owned snapshot/)
})

test('fixed string accounting requires an exact match and never calls a user predicate early', () => {
  let calls = 0
  const choice = oneOf('猫')
  const node = (data: unknown) => ({
    kind: 'item',
    span: { start: 0, end: 0 },
    data
  })
  const build = (
    data: unknown,
    check: (value: unknown) => boolean,
    payloadBytes = 0
  ) =>
    createDocument({
      input: { source: '', children: [node(data)] },
      schema: createDocumentSchema({
        definitions: [defineNode({ kind: 'item', data: check })]
      }),
      limits: { ...documentLimits, payloadBytes }
    })

  expect(build('猫', choice).nodeCount).toBe(1)
  expect(() => build('犬', choice)).toThrow(/payload byte limit/)
  expect(() =>
    build('猫', value => {
      calls++
      return choice(value)
    })
  ).toThrow(/payload byte limit/)
  expect(calls).toBe(0)
  expect(() => build('\ud800', oneOf('\ud800'), 3)).toThrow(
    /unpaired surrogate/
  )
})

test('tagged records validate the discriminator without invoking accessors', () => {
  let reads = 0
  const data = {
    get type() {
      reads++
      return 'item'
    }
  }
  const definition = defineNode({
    kind: 'box',
    data: taggedUnion('type', [['item', recordOf({ type: oneOf('item') })]])
  })

  expect(() =>
    createDocument({
      input: {
        source: '',
        children: [{ kind: 'box', span: { start: 0, end: 0 }, data }]
      },
      schema: createDocumentSchema({ definitions: [definition] })
    })
  ).toThrow(expect.objectContaining({ path: '$.children[0].data["type"]' }))
  expect(reads).toBe(0)
})

test('views with different payload costs share the validation guard', () => {
  const typed = createDocumentSchema({
    definitions: [defineNode({ kind: 'item', data: oneOf('fixed') })]
  })
  const generic = createDocumentSchema().withUnknownNodes()
  const document = createDocument({
    input: {
      source: '',
      children: [{ kind: 'item', data: 'fixed', span: { start: 0, end: 0 } }]
    },
    schema: typed
  })
  const view = document.withSchema(generic)
  const reentrant = defineNode({
    kind: 'item',
    data: () => {
      view.withSchema(typed)
      return true
    }
  })

  expect(() =>
    document.withSchema(createDocumentSchema({ definitions: [reentrant] }))
  ).toThrow(/not reentrant/)
  expect(view.withSchema(typed).nodeAt(0)).toBe(document.nodeAt(0))
})
