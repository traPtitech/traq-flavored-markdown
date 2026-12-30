import { defineNode } from '@traq-flavored-markdown/core'
import {
  type DocumentTree,
  type NodeInput as Node,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { expect, test } from 'bun:test'

import { analyzeMessage, endsWithStandaloneLink } from '../src/messages.js'
import { schema } from '../src/nodes.js'
import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView,
  defineRenderPlugin
} from '../src/renderer/index.js'

const permissiveSchema = schema.withUnknownNodes()
const messageContext = (input: DocumentTree) =>
  createDocument({ schema: permissiveSchema, input })
const origin = 'https://q.example.test'
const id = '00000000-0000-0000-0000-000000000001'
const file = `${origin}/files/${id}`
const views = createMessageView({ origin, renderers: createMessageRenderers() })

test('empty quote presentation still honors a node-bound child replacement', () => {
  const quote = {
    kind: names.Blockquote,
    data: {},
    span: { start: 0, end: 1 },
    children: []
  }

  const document = messageContext({ source: '>', children: [quote] })

  expect(
    createHtmlRenderer().render(document, {
      changes: [
        {
          kind: 'replaceChildren',
          node: document.resolveNode(quote),
          text: '<replacement>'
        }
      ]
    })
  ).toBe('<blockquote>\n&lt;replacement&gt;</blockquote>\n')
})

test('configure adds application handlers and replaces builtins', () => {
  const annotation = defineNode({ kind: 'annotation', data: () => true })
  const document = createDocument({
    schema: schema.extend({ definitions: [annotation] }),
    input: {
      source: '*',
      children: [{ kind: 'annotation', data: {}, span: { start: 0, end: 1 } }]
    }
  })
  const customized = createHtmlRenderer({
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.add(annotation, (_, ctx) =>
          ctx.element('mark', {}, 'original')
        )
        handlers.replace(annotation, (_, ctx) =>
          ctx.element('mark', {}, 'updated')
        )
        handlers.replace(definitions.Text, (_, ctx) =>
          ctx.element('b', {}, 'text')
        )
      })
    ]
  })
  expect(customized.render(document)).toBe('<mark>updated</mark>')
  expect(
    customized.render(
      createDocument({
        schema: schema.extend({ definitions: [annotation] }),
        input: { source: 'x', children: [text('x', 0)] }
      })
    )
  ).toBe('<b>text</b>')
})

test('message preparation includes custom inline roles before validating builtin parents', () => {
  const annotation = defineNode({
    kind: 'app.annotation',
    data: () => true,
    structure: {
      role: 'inline',
      children: { kind: 'leaf' }
    }
  })

  const input = createDocument({
    schema: schema.extend({ definitions: [annotation] }),
    input: {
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
  })

  const renderer = createMessageView({
    origin,
    renderers: createMessageRenderers({
      plugins: {
        shared: [
          defineRenderPlugin(handlers => {
            handlers.add(annotation, (_, ctx) =>
              ctx.element('mark', {}, 'custom')
            )
          })
        ]
      }
    })
  })

  const configured = renderer.prepare(input)

  expect(configured.renderStandard()).toBe('<p><mark>custom</mark></p>\n')
  expect(configured.renderCondensed()).toBe('<mark>custom</mark>')
})

function text(value: string, start: number): Node {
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
): Node {
  return {
    kind: names.Link,
    data: {
      destination: { kind: 'absolute', url: destination },
      title: null,
      form
    },
    span: { start, end: start + label.length },
    children: [text(label, start)]
  }
}

test('analysis rejects asynchronous link policies before preparing resource cards', () => {
  const document = messageContext({
    source: file,
    children: [link('linkify', file, 0)]
  })

  expect(() =>
    // @ts-expect-error A JavaScript caller may return a promise.
    analyzeMessage(document, origin, async () => false)
  ).toThrow(/URL policy/)
})

test('nested rendering restores the outer link decisions', () => {
  const document = messageContext({
    source: file,
    children: [link('linkify', file, 0)]
  })
  let allowed = true
  let nested = false
  let inner: string | undefined
  const renderers = createMessageRenderers({
    links: { validate: () => allowed },
    plugins: {
      standard: [
        defineRenderPlugin(standard => {
          standard.wrap(definitions.Link, (_node, _ctx, next) => {
            if (!nested) {
              nested = true
              inner = renderers.standard.render(document)
            }

            return next()
          })
        })
      ]
    }
  })
  const view = createMessageView({ origin, renderers })

  const outer = view.prepare(document)
  allowed = false
  expect(outer.renderStandard()).toContain('<a ')
  expect(inner).toBe(file)
})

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

  const analysis = analyzeMessage(document, origin)
  expect(Object.isFrozen(analysis.links)).toBe(true)
  expect(Object.isFrozen(analysis.trailingLinks)).toBe(true)
  expect(analysis.trailingLinks).toEqual(analysis.links)
  expect(analysis.links[0]!.node).toBe(document.nodeAt(1))

  expect(analysis.resourceLinks).toEqual([
    { type: 'file', id },
    { type: 'message', id }
  ])
})

test('message analysis suppresses trailing cards without changing the AST', () => {
  const source = `body\n${file}`

  const paragraph: Node = {
    kind: names.Paragraph,
    data: {},
    span: { start: 0, end: source.length },
    children: [
      text('body', 0),
      { kind: names.Softbreak, data: {}, span: { start: 4, end: 5 } },
      link('linkify', file, 5)
    ]
  }

  const document = messageContext({ source, children: [paragraph] })
  const original = structuredClone(document.children)

  const prepared = views.prepare(document)

  expect(prepared.renderStandard()).toBe('<p>body</p>\n')
  expect(prepared.renderCondensed()).toBe('body')
  expect(prepared.resourceLinks).toEqual([{ type: 'file', id }])
  expect(document.children).toEqual(original)
})

test('rejected links remain visible and do not produce cards', () => {
  const source = `body\n${file}`

  const document = messageContext({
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
  })

  const original = structuredClone(document.children)

  const rejected = createMessageView({
    origin,
    renderers: createMessageRenderers({ links: { validate: () => false } })
  })

  const blocked = rejected.prepare(document)

  expect(blocked.renderStandard()).toContain(file)
  expect(blocked.renderCondensed()).toContain(file)
  expect(blocked.resourceLinks).toEqual([])

  expect(endsWithStandaloneLink(document, origin, () => false)).toBe(false)
  expect(document.children).toEqual(original)
})

test('condensed labels come from an overlay while explicit links retain markup', () => {
  const source = `[file](${file})`

  const document = messageContext({
    source,
    children: [
      {
        kind: names.Paragraph,
        data: {},
        span: { start: 0, end: source.length },
        children: [link('explicit', 'file', 0)]
      }
    ]
  })

  const prepared = views.prepare(document)

  const standard = prepared.renderStandard()
  const condensed = prepared.renderCondensed()
  expect(standard).toContain('>file</a>')
  expect(condensed).toContain('>[[添付ファイル]]</a>')
  expect(condensed).not.toContain('>file</a>')

  const custom = createMessageView({
    origin,
    renderers: createMessageRenderers({ labels: { file: '<img src=x>' } })
  })

  expect(custom.prepare(document).renderCondensed()).toContain(
    '>&lt;img src=x&gt;</a>'
  )
})

test('message consumers preserve owned input and reject invalid trees', () => {
  const node = text('before', 0)
  const document = { source: 'before', children: [node] }

  const owned = messageContext(document)
  ;(node.data as { value: string }).value = 'after'

  const originalMessage = views.prepare(owned)

  expect(originalMessage.renderStandard()).toBe('before')
  expect(originalMessage.renderCondensed()).toBe('before')
  const prepared = views.prepare(messageContext(document))

  expect(prepared.renderStandard()).toBe('after')
  expect(prepared.renderCondensed()).toBe('after')

  const children: Node[] = []
  const cycle: Node = {
    kind: 'custom',
    data: {},
    span: { start: 0, end: 0 },
    children
  }

  children.push(cycle)

  expect(() =>
    views
      .prepare(messageContext({ source: '', children: [cycle] }))
      .renderStandard()
  ).toThrow(/tree/)
})
