import type { MutableNode } from '@traq-flavored-markdown/core'
import { defineNode } from '@traq-flavored-markdown/core'
import { PluginDeclaration as Declaration } from '@traq-flavored-markdown/core/definitions'
import { RenderPlugin } from '@traq-flavored-markdown/core/renderer'
import type {
  ReadonlyDocument,
  ReadonlyNode
} from '@traq-flavored-markdown/core/renderer'
import { names } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { expect, test } from 'bun:test'

import {
  createHtmlRenderer,
  createMessageRenderer
} from '../../../../../tests/support/traq-markdown.ts'
import {
  analyzeMessage,
  endsWithResourceCard,
  schema
} from '../../../../../tests/support/traq-markdown.ts'
import { messageRenderPlan } from '../../../../profiles/traq/typescript/src/traq/views/plan.js'

const permissiveSchema = schema.withUnknownNodes()
const messageContext = permissiveSchema.createDocument.bind(permissiveSchema)
const origin = 'https://q.example.test'
const id = '00000000-0000-0000-0000-000000000001'
const file = `${origin}/files/${id}`
const views = createMessageRenderer({ origin })

test('empty quote presentation still honors a node-bound child replacement', () => {
  const quote = {
    kind: names.Blockquote,
    data: {},
    span: { start: 0, end: 1 },
    children: []
  }

  expect(
    createHtmlRenderer().render(
      { source: '>', children: [quote] },
      { childText: new Map([[quote, '<replacement>']]) }
    )
  ).toBe('<blockquote>\n&lt;replacement&gt;</blockquote>\n')
})

test('SDK composes returned built-in values with third-party plugins', () => {
  const original = new RenderPlugin(new Declaration('annotation')).withHandler(
    'annotation',
    () => '<mark>original</mark>'
  )

  const updated = original.withReplacedHandler(
    'annotation',
    () => '<mark>updated</mark>'
  )

  const source = '*'

  const document: ReadonlyDocument = {
    source,
    children: [
      {
        kind: 'annotation',
        data: {},
        span: { start: 0, end: 1 }
      }
    ]
  }

  const customized = createHtmlRenderer({
    plugins: [updated],

    configurePlugins(plugins) {
      return {
        ...plugins,
        common: plugins.common.withReplacedHandler(
          names.Text,
          () => '<b>text</b>'
        )
      }
    }
  })

  expect(customized.render(document)).toBe('<mark>updated</mark>')

  expect(createHtmlRenderer({ plugins: [original] }).render(document)).toBe(
    '<mark>original</mark>'
  )

  expect(
    customized.render({
      source: 'x',
      children: [
        { kind: names.Text, data: { value: 'x' }, span: { start: 0, end: 1 } }
      ]
    })
  ).toBe('<b>text</b>')
})

test('message preparation includes custom inline roles before validating builtin parents', () => {
  const annotation = defineNode('app.annotation', () => true, {
    role: 'inline',
    children: { kind: 'leaf' }
  })

  const plugin = new RenderPlugin(
    new Declaration('inline-annotation')
  ).withHandler(annotation, () => '<mark>custom</mark>')

  const input = {
    source: '',
    children: [
      {
        kind: names.Paragraph,
        data: {},
        span: { start: 0, end: 0 },
        children: [
          { kind: annotation.kind, data: {}, span: { start: 0, end: 0 } }
        ]
      }
    ]
  }

  const rendered = createMessageRenderer({
    origin,
    plugins: [plugin],
    schema: schema.extend([annotation])
  }).render(input)

  expect(rendered.standard.html).toBe('<p><mark>custom</mark></p>\n')
  expect(rendered.condensed.html).toBe('<mark>custom</mark>')
})

function text(value: string, start: number): ReadonlyNode {
  return {
    kind: names.Text,
    data: { value },
    span: { start, end: start + value.length }
  }
}

function link(
  form: 'explicit' | 'linkify',
  label: string,
  start: number,
  destination = file
): ReadonlyNode {
  return {
    kind: names.Link,
    data: { destination, title: null, form },
    span: { start, end: start + label.length },
    children: [text(label, start)]
  }
}

test('resource identity includes its kind when file and message UUIDs coincide', () => {
  const message = `${origin}/messages/${id}`
  const source = `${file}\n${message}`

  const document = messageContext({
    source,
    children: [
      {
        kind: names.Paragraph,
        data: {},
        span: { start: 0, end: source.length },
        children: [
          link('linkify', file, 0),
          {
            kind: names.Softbreak,
            data: {},
            span: { start: file.length, end: file.length + 1 }
          },
          link('linkify', message, file.length + 1, message)
        ]
      }
    ]
  })

  expect(analyzeMessage(document, origin).cards).toEqual([
    { type: 'file', id },
    { type: 'message', id }
  ])
})

test('message analysis suppresses trailing cards without changing the AST', () => {
  const source = `body\n${file}`

  const paragraph: ReadonlyNode = {
    kind: names.Paragraph,
    data: {},
    span: { start: 0, end: source.length },
    children: [
      text('body', 0),
      { kind: names.Softbreak, data: {}, span: { start: 4, end: 5 } },
      link('linkify', file, 5)
    ]
  }

  const document: ReadonlyDocument = { source, children: [paragraph] }
  const original = structuredClone(document)

  const standard = views.standard.render(document)
  const condensed = views.condensed.render(document)
  expect(standard.html).toBe('<p>body</p>\n')
  expect(condensed.html).toBe('body')
  expect(standard.cards).toEqual([{ type: 'file', id }])
  expect(condensed.cards).toEqual(standard.cards)
  expect(document).toEqual(original)
})

test('rejected links remain visible and do not produce cards', () => {
  const source = `body\n${file}`

  const document: ReadonlyDocument = {
    source,
    children: [
      {
        kind: names.Paragraph,
        data: {},
        span: { start: 0, end: source.length },
        children: [
          text('body', 0),
          { kind: names.Softbreak, data: {}, span: { start: 4, end: 5 } },
          link('linkify', file, 5)
        ]
      }
    ]
  }

  const original = structuredClone(document)

  const rejected = createMessageRenderer({
    origin,
    links: { validate: () => false }
  })

  for (const view of [rejected.standard, rejected.condensed]) {
    const result = view.render(document)
    expect(result.html).toContain(file)
    expect(result.cards).toEqual([])
  }

  expect(endsWithResourceCard(document, origin, () => false)).toBe(false)
  expect(document).toEqual(original)
})

test('condensed labels come from an overlay while explicit links retain markup', () => {
  const source = `[file](${file})`

  const document: ReadonlyDocument = {
    source,
    children: [
      {
        kind: names.Paragraph,
        data: {},
        span: { start: 0, end: source.length },
        children: [link('explicit', 'file', 0)]
      }
    ]
  }

  const standard = views.standard.render(document).html
  const condensed = views.condensed.render(document).html
  expect(standard).toContain('>file</a>')
  expect(condensed).toContain('>[[添付ファイル]]</a>')
  expect(condensed).not.toContain('>file</a>')

  const context = messageContext(document)
  const analysis = messageRenderPlan(analyzeMessage(context, origin))

  analysis.childText.set(
    context.node(document.children[0]!.children![0]!),
    '<img src=x>'
  )

  expect(
    createHtmlRenderer().createSession(context).render(analysis)
  ).toContain('>&lt;img src=x&gt;</a>')
})

test('both message views share an owned preparation and reject invalid trees before analysis', () => {
  const node = text('before', 0)
  const document = { source: 'before', children: [node] }

  const prepared = views.prepare(document)
  ;(node.data as { value: string }).value = 'after'
  expect(prepared.renderStandard().html).toBe('before')
  expect(prepared.renderCondensed().html).toBe('before')

  expect(views.render(document)).toEqual({
    standard: views.standard.render(document),
    condensed: views.condensed.render(document)
  })

  const cycle: MutableNode = {
    kind: 'custom',
    data: {},
    span: { start: 0, end: 0 },
    children: []
  }

  cycle.children!.push(cycle)

  expect(() =>
    views.standard.render({ source: '', children: [cycle] })
  ).toThrow(/tree/)
})
