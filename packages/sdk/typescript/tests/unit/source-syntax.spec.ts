import {
  type Document,
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import {
  FlatInput,
  createDocument,
  isDocument
} from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import { createSyntaxDocument } from '../../src/runtime/syntax.js'

const schema = createDocumentSchema().withUnknownNodes()

function flatInput() {
  return new FlatInput('😀 **x**', [
    {
      parent: -1,
      end: 2,
      node: {
        kind: 'fixture.paragraph',
        span: { start: 0, end: 10 },
        data: {}
      }
    },
    {
      parent: 0,
      end: 2,
      node: {
        kind: 'fixture.text',
        span: { start: 0, end: 10 },
        data: { value: '😀 **x**' }
      }
    }
  ])
}

function records() {
  return {
    nodes: [
      null,
      {
        content: [{ start: 7, end: 8 }],
        markers: [{ kind: 'open', spans: [{ start: 5, end: 7 }] }]
      }
    ],
    detached: [{ kind: 'definition', spans: [{ start: 0, end: 4 }] }]
  }
}

test('a syntax document owns the nodes, facts and detached markers together', () => {
  const input = records()
  const parsed = createSyntaxDocument(
    flatInput(),
    schema,
    documentLimits,
    input
  )
  const plain: Document = parsed
  const node = plain.nodeAt(1)
  const facts = parsed.syntaxFor(node)

  expect(isDocument(parsed)).toBe(true)
  expect(parsed.withSchema(schema)).toBe(parsed)
  const checked = parsed.withSchema(schema.withUnknownNodes())
  expect(checked).not.toBe(parsed)
  expect(checked.nodeAt(1)).toBe(node)

  expect(checked.syntaxFor(node)).toBe(facts)
  expect(checked.detachedMarkers).toBe(parsed.detachedMarkers)
  expect(Object.isFrozen(parsed)).toBe(true)
  expect(parsed.syntaxFor(plain.nodeAt(0))).toBeUndefined()
  expect(parsed.syntaxFor(plain.children[0]!.children[0]!)).toBe(facts)
  const foreign = createDocument({ schema, input: flatInput() })
  expect(() => parsed.syntaxFor(foreign.nodeAt(1))).toThrow(/does not belong/)

  input.nodes[1]!.content[0]!.end = 9
  input.detached[0]!.spans[0]!.start = 4
  expect(facts?.content).toEqual([{ start: 7, end: 8 }])
  expect(parsed.detachedMarkers[0]?.spans).toEqual([{ start: 0, end: 4 }])
  expect(Object.isFrozen(facts?.content)).toBe(true)
  expect(Object.isFrozen(facts?.markers[0]?.spans)).toBe(true)
  expect(Object.isFrozen(parsed.detachedMarkers)).toBe(true)
  expect(Object.isFrozen(parsed.detachedMarkers[0]?.spans[0])).toBe(true)
})

test('syntax documents apply the supplied schema and limits once', () => {
  let checks = 0
  const definition = defineNode({
    kind: 'fixture.value',
    data: (value): value is string => {
      checks++
      return typeof value === 'string'
    }
  })
  const typedSchema = createDocumentSchema({ definitions: [definition] })
  const flat = new FlatInput('x', [
    {
      parent: -1,
      end: 1,
      node: { kind: 'fixture.value', span: { start: 0, end: 1 }, data: 'x' }
    }
  ])
  const syntax = { nodes: [null], detached: [] }
  const parsed = createSyntaxDocument(flat, typedSchema, documentLimits, syntax)
  const plain: Document<{ kind: 'fixture.value'; data: string }> = parsed

  expect(plain.withSchema(typedSchema)).toBe(parsed)
  expect(plain.nodeAt(0).data).toBe('x')
  expect(checks).toBe(1)
  expect(() =>
    createSyntaxDocument(
      flat,
      typedSchema,
      { ...documentLimits, nodes: 0 },
      syntax
    )
  ).toThrow(/node limit/)
})

test('detached prefixes preserve tab widths and empty spans', () => {
  const prefix = Object.defineProperties(
    {},
    {
      kind: { value: 'prefix' },
      spans: { value: [] },
      columns: { value: 4 },
      text: { value: '\t' }
    }
  )

  const input = { nodes: [], detached: [prefix] }
  const parsed = createSyntaxDocument(
    new FlatInput('\t', []),
    schema,
    documentLimits,
    input
  )

  expect(parsed.detachedMarkers).toEqual([
    { kind: 'prefix', spans: [], columns: 4, text: '\t' }
  ])
})

test('malformed records and source boundaries are rejected before binding', () => {
  for (const input of [
    { nodes: [], detached: [] },
    { nodes: new Array(2), detached: [] },
    { nodes: [null, null, null], detached: [] },
    { nodes: [null, null], detached: [{ kind: 'prefix', spans: [] }] },
    {
      nodes: [null, null],
      detached: [{ kind: 'prefix', spans: [], columns: 1 }]
    },
    {
      nodes: [null, null],
      detached: [{ kind: 'prefix', spans: [], text: ' ' }]
    },
    {
      nodes: [null, null],
      detached: [{ kind: 'open', spans: [], columns: 1 }]
    },
    { nodes: [null, null], detached: [{ kind: 'close', spans: [], text: '' }] },
    {
      nodes: [null, null],
      detached: [{ kind: 'separator', spans: [], columns: null }]
    },
    {
      nodes: [null, { content: [{ start: 1, end: 4 }], markers: [] }],
      detached: []
    },
    {
      nodes: [null, { content: [], markers: [{ kind: 'bogus', spans: [] }] }],
      detached: []
    },
    {
      nodes: [
        null,
        {
          content: [],
          markers: [{ kind: 'prefix', spans: [], columns: 1000, text: '' }]
        }
      ],
      detached: []
    },
    {
      nodes: [
        null,
        {
          content: [],
          markers: [{ kind: 'prefix', spans: [], columns: 1, text: '\ud800' }]
        }
      ],
      detached: []
    }
  ]) {
    expect(() =>
      createSyntaxDocument(flatInput(), schema, documentLimits, input)
    ).toThrow()
  }
})

test('flat records support deeply nested ASTs without a recursive wire schema', () => {
  const kinds = [
    ...Array<string>(60).fill('fixture.blockquote'),
    'fixture.paragraph',
    'fixture.text'
  ]
  const flat = new FlatInput(
    'x',
    kinds.map((kind, id) => ({
      parent: id - 1,
      end: kinds.length,
      node: {
        kind,
        span: { start: 0, end: 1 },
        data: kind === 'fixture.text' ? { value: 'x' } : {}
      }
    }))
  )
  const parsed = createSyntaxDocument(flat, schema, documentLimits, {
    nodes: kinds.map(() => null),
    detached: []
  })

  for (const node of parsed.walk()) {
    expect(parsed.syntaxFor(node)).toBeUndefined()
  }
})
