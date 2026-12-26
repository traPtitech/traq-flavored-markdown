import {
  createDocumentSchema,
  defineNode,
  documentLimits
} from '@traq-flavored-markdown/core'
import type { DocumentSchema, Node } from '@traq-flavored-markdown/core'
import { Document, FlatInput } from '@traq-flavored-markdown/core/spi'
import type { SourceSyntax, SyntaxMarker } from '@traq-flavored-markdown/sdk'
import { expect, test } from 'bun:test'

import { createEditingAnalyzer, planLineBreak } from '../../src/index.js'

function fixture(
  flat: FlatInput,
  schema: DocumentSchema,
  syntax: { nodes: (SourceSyntax | null)[]; detached: SyntaxMarker[] }
) {
  class FixtureDocument extends Document {
    get detachedMarkers() {
      return syntax.detached
    }
    syntaxFor(node: Node) {
      return syntax.nodes[this.indexOf(node)] ?? undefined
    }
  }

  return new FixtureDocument(flat, { schema, limits: documentLimits })
}

const schema = createDocumentSchema().withUnknownNodes()

test('source editing uses the application’s node roles and list syntax', () => {
  const source = '@a item'
  const kind = 'app.lettered_item'
  const customSchema = createDocumentSchema({
    definitions: [defineNode({ kind, data: () => true })]
  })
  const flat = new FlatInput(source, [
    {
      parent: -1,
      end: 1,
      node: { kind, span: { start: 0, end: source.length }, data: {} }
    }
  ])
  const parsed = fixture(flat, customSchema, {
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

test('editor ranges use UTF-16 and are cached by syntax document', () => {
  const parse = () =>
    fixture(
      new FlatInput('😀 **x**', [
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
          node: { kind: 'fixture.text', span: { start: 0, end: 10 }, data: {} }
        }
      ]),
      schema,
      {
        nodes: [null, { content: [{ start: 7, end: 8 }], markers: [] }],
        detached: [{ kind: 'definition', spans: [{ start: 0, end: 4 }] }]
      }
    )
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
