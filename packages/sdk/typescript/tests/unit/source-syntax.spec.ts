import {
  DocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import { Document, FlatInput } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

import { createEditingAnalyzer, planLineBreak } from '../../src/editor/index.js'
import { createSyntaxDocument } from '../../src/runtime/syntax.js'

const schema = new DocumentSchema([]).withUnknownNodes()

test('source editing uses the application’s node roles and list syntax', () => {
  const source = '@a item'
  const kind = 'app.lettered_item'
  const customSchema = new DocumentSchema([defineNode(kind, () => true)])
  const flat = new FlatInput(source, [
    {
      parent: -1,
      end: 1,
      node: { kind, span: { start: 0, end: source.length }, data: {} }
    }
  ])
  const parsed = createSyntaxDocument(flat, customSchema, documentLimits, {
    nodes: [
      {
        content: [{ start: 3, end: 7 }],
        markers: [
          { kind: 'open', spans: [{ start: 0, end: 2 }] },
          {
            kind: 'prefix',
            spans: [{ start: 0, end: 3 }],
            columns: 3,
            text: '@a '
          }
        ]
      }
    ],
    detached: []
  })
  const analyze = createEditingAnalyzer({
    role: node => (node.kind === kind ? 'list' : undefined),
    quotePrefix: '| ',
    listMarkers: () => ({ next: '@b', child: '@a' })
  })

  const cursor = source.length
  const plan = planLineBreak(
    source,
    { from: cursor, to: cursor },
    {
      analyze: () => analyze(parsed)
    }
  )

  expect(plan.changes).toEqual([{ from: cursor, to: cursor, text: '\n@b ' }])
  expect(plan.completion?.child).toBe('   @a ')
})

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

test('editor ranges use UTF-16 and are cached by syntax document', () => {
  const parse = () =>
    createSyntaxDocument(flatInput(), schema, documentLimits, records())
  const document = parse()
  const analyze = createEditingAnalyzer({
    role: () => undefined,
    quotePrefix: '> ',
    listMarkers: marker => ({ next: marker, child: marker })
  })
  const analysis = analyze(document)

  expect(analysis.document).toBe(document)
  expect(analyze(document)).toBe(analysis)
  expect(analyze(parse())).not.toBe(analysis)
  expect(analysis.nodes).toHaveLength(1)
  expect(analysis.nodes[0]?.node).toBe(document.nodeAt(1))
  expect(analysis.nodes[0]?.content).toEqual([{ from: 5, to: 6 }])
  expect(analysis.detached).toEqual([
    { kind: 'definition', ranges: [{ from: 0, to: 2 }] }
  ])
})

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

  expect(parsed).toBeInstanceOf(Document)
  expect(schema.createDocument(parsed)).toBe(parsed)
  expect(Object.isFrozen(parsed)).toBe(true)
  expect(parsed.syntaxFor(plain.nodeAt(0))).toBeUndefined()
  expect(parsed.syntaxFor(plain.children[0]!.children[0]!)).toBe(facts)
  const foreign = schema.createDocument(flatInput())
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
  const definition = defineNode('fixture.value', (value): value is string => {
    checks++
    return typeof value === 'string'
  })
  const typedSchema = new DocumentSchema([definition])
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

  expect(typedSchema.createDocument(plain)).toBe(parsed)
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

test('malformed records and source boundaries are rejected before binding', () => {
  for (const input of [
    { nodes: [], detached: [] },
    { nodes: new Array(2), detached: [] },
    { nodes: [null, null, null], detached: [] },
    { nodes: [null, null], detached: [{ kind: 'prefix', spans: [] }] },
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
