import { html } from '@traq-flavored-markdown/core/renderer'
import {
  type DocumentTree as Document,
  type NodeInput as Node,
  createDocument
} from '@traq-flavored-markdown/core/spi'
import { names, schema } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { expect, test } from 'bun:test'

import { createHtmlRenderer } from '../src/renderer/index.js'

test('empty highlighted HTML is explicit while undefined selects escaped source', () => {
  const document = {
    source: 'source',
    children: [
      {
        kind: names.CodeBlock,
        data: { fenced: true, info: 'text', literal: 'source' },
        span: { start: 0, end: 6 }
      }
    ]
  }

  const input = createDocument({ schema, input: document })
  expect(
    createHtmlRenderer({
      highlight: () => ({ content: '' })
    }).render(input)
  ).toBe('<pre><code></code></pre>\n')

  expect(
    createHtmlRenderer({
      highlight: () => ({
        content: '<b>source</b>',
        caption: '<file>',
        language: 'test'
      })
    }).render(input)
  ).toBe(
    '<pre><cite>&lt;file&gt;</cite><code class="lang-test">&lt;b&gt;source&lt;/b&gt;</code></pre>\n'
  )

  expect(
    createHtmlRenderer({
      highlight: () => ({ content: html.element('b', {}, 'source') })
    }).render(input)
  ).toBe('<pre><code><b>source</b></code></pre>\n')

  expect(createHtmlRenderer({ highlight: () => undefined }).render(input)).toBe(
    '<pre><code class="language-text">source</code></pre>\n'
  )
})

test('display defaults resolve undefined before HTML and link handlers run', () => {
  const source = '<script>evil()</script>'

  const raw = {
    source,
    children: [
      {
        kind: names.HtmlInline,
        data: { literal: source },
        span: { start: 0, end: source.length }
      }
    ]
  }

  expect(
    createHtmlRenderer({ rawHtml: undefined }).render(
      createDocument({ schema, input: raw })
    )
  ).toBe('&lt;script&gt;evil()&lt;/script&gt;')

  expect(
    createHtmlRenderer({ rawHtml: 'passthrough' }).render(
      createDocument({ schema, input: raw })
    )
  ).toBe(source)

  const unsafe = {
    source: '[x](javascript:x)',
    children: [
      {
        kind: names.Link,
        data: {
          destination: { kind: 'absolute', url: 'javascript:x' },
          title: null,
          form: 'explicit'
        },
        span: { start: 0, end: 17 },
        children: [
          { kind: names.Text, data: { value: 'x' }, span: { start: 1, end: 2 } }
        ]
      }
    ]
  }

  expect(
    createHtmlRenderer({ validateLink: undefined }).render(
      createDocument({ schema, input: unsafe })
    )
  ).toBe('x')

  for (const policy of [
    () => Promise.resolve(false),
    () => Promise.reject(new Error('rejected')),
    () => 'false',
    () => ({ then: () => false })
  ]) {
    const validateLink = policy as unknown as () => boolean
    expect(() =>
      createHtmlRenderer({ validateLink }).render(
        createDocument({ schema, input: unsafe })
      )
    ).toThrow(/URL policy/)
  }
})

test('rejected images use the link policy and escape their labels and attributes', () => {
  const destination = 'https://example.test/a.png?a=1&b=2'
  const source = `![<image>&](${destination})`

  const document = {
    source,
    children: [
      {
        kind: names.Image,
        data: { destination, title: 'a"b', labelSource: '<image>&' },
        span: { start: 0, end: source.length },
        children: [
          {
            kind: names.Text,
            data: { value: '<image>&' },
            span: { start: 2, end: 10 }
          }
        ]
      }
    ]
  }

  expect(() =>
    createHtmlRenderer({
      // @ts-expect-error JavaScript policies can return a promise.
      validateImage: async () => false
    }).render(createDocument({ schema, input: document }))
  ).toThrow(/URL policy/)

  expect(
    createHtmlRenderer({
      validateImage: () => false,
      linkAttributes: { target: '_blank', rel: 'noopener' }
    }).render(createDocument({ schema, input: document }))
  ).toBe(
    '<a href="https://example.test/a.png?a=1&amp;b=2" title="a&quot;b" target="_blank" rel="noopener">&lt;image&gt;&amp;</a>'
  )

  expect(() =>
    createHtmlRenderer({
      validateImage: () => false,
      linkAttributes: { HREF: 'javascript:bad' }
    }).render(createDocument({ schema, input: document }))
  ).toThrow(/Conflicting HTML attribute/)

  expect(
    createHtmlRenderer({
      validateImage: () => false,
      validateLink: () => false
    }).render(createDocument({ schema, input: document }))
  ).toBe('&lt;image&gt;&amp;')
})

test('a rejected image inside a link keeps the enclosing destination even when its own URL is rejected', () => {
  const destination = 'https://example.test/page'
  const imageUrl = 'https://blocked.test/badge.svg'
  const source = `[![badge](${imageUrl})](${destination})`

  const document = {
    source,
    children: [
      {
        kind: names.Link,
        data: {
          destination: { kind: 'absolute', url: destination },
          title: null,
          form: 'explicit'
        },
        span: { start: 0, end: source.length },
        children: [
          {
            kind: names.Image,
            data: {
              destination: imageUrl,
              title: null,
              labelSource: 'badge'
            },
            span: { start: 1, end: source.indexOf(')]') + 1 },
            children: [
              {
                kind: names.Text,
                data: { value: 'badge' },
                span: { start: 3, end: 8 }
              }
            ]
          }
        ]
      }
    ]
  }

  expect(
    createHtmlRenderer({
      validateImage: () => false,
      validateLink: url => url === destination
    }).render(createDocument({ schema, input: document }))
  ).toBe(`<a href="${destination}">badge</a>`)
})

test('list layout uses visible children and applies item replacement through renderChildren', () => {
  const text = (start: number): Node => ({
    kind: names.Text,
    data: { value: start ? 'b' : 'a' },
    span: { start, end: start + 1 }
  })

  const paragraph = (start: number): Node => ({
    kind: names.Paragraph,
    data: {},
    span: { start, end: start + 1 },
    children: [text(start)]
  })

  const first: Node = {
    kind: names.ListItem,
    data: {},
    span: { start: 0, end: 1 },
    children: [paragraph(0)]
  }

  const second: Node = {
    kind: names.ListItem,
    data: {},
    span: { start: 1, end: 2 },
    children: [paragraph(1)]
  }

  const document: Document = {
    source: 'ab',
    children: [
      {
        kind: names.List,
        data: {
          kind: { type: 'ordered', start: 3, delimiter: 'parenthesis' },
          tight: true
        },
        span: { start: 0, end: 2 },
        children: [first, second]
      }
    ]
  }

  const view = createHtmlRenderer()

  const owned = createDocument({ schema, input: document })
  const items = owned.children[0]!.children
  expect(view.render(owned)).toBe(
    '<ol start="3">\n<li>a</li>\n<li>b</li>\n</ol>\n'
  )

  expect(
    view.render(owned, {
      changes: [
        { kind: 'omit', node: items[0]! },
        { kind: 'replaceChildren', node: items[1]!, text: '<replacement>' }
      ]
    })
  ).toBe('<ol start="3">\n<li>&lt;replacement&gt;</li>\n</ol>\n')
})
