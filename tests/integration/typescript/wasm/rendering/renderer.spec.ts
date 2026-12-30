import * as common from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createDocumentSchema, defineNode } from '@traq-flavored-markdown/core'
import {
  type RenderHandlers,
  createRenderer,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import { createHighlighter } from '@traq-flavored-markdown/plugin-commonmark/highlight'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { definitions as extensionDefinitions } from '@traq-flavored-markdown/plugin-extensions/nodes'
import { definitions as traqDefinitions } from '@traq-flavored-markdown/plugin-traq/nodes'
import { expect, test } from 'bun:test'
import MarkdownIt from 'markdown-it'

import {
  createHtmlRenderer,
  createMessageRenderers,
  createMessageView,
  schema
} from '../../../../support/traq-markdown.ts'
import { commonParser, parser } from './setup.js'

test('both CommonMark renderers consume parsed documents directly', () => {
  for (const view of [
    common.createHtmlRenderer(),
    createRenderer(common.createHtmlPlugin()),
    createRenderer(common.createSpecHtmlPlugin())
  ]) {
    expect(Object.keys(view)).toEqual(['render'])
    expect(view.render(parser.parse('**bold**'))).toBe(
      '<p><strong>bold</strong></p>\n'
    )
    expect(view.render(parser.parseInline('**bold**'))).toBe(
      '<strong>bold</strong>'
    )
  }
})

test('replacement preserves unrelated defaults and other renderers', () => {
  const document = parser.parse('**bold** [link](https://example.com)')
  const plugin = common.createHtmlPlugin()
  const before = createRenderer(plugin)
  const custom = createRenderer([
    plugin,
    defineRenderPlugin(handlers => {
      handlers.replace(definitions.Link, (_node, context) =>
        context.renderChildren()
      )
    })
  ])

  expect(custom.render(document)).toBe('<p><strong>bold</strong> link</p>\n')
  expect(before.render(document)).toContain('<a ')
  expect(createRenderer(plugin).render(document)).toContain('<a ')
})

test('a renderer can add a handler for a node from another grammar', () => {
  const view = createRenderer([
    common.createHtmlPlugin(),
    defineRenderPlugin(handlers => {
      handlers.add(extensionDefinitions.InlineMath, (node, context) =>
        context.fallback(node)
      )
    })
  ])

  expect(view.render(parser.parse('$x$'))).toBe('<p>$x$</p>\n')
})

test('custom definitions belong to both the document schema and the renderer', () => {
  const annotation = defineNode({
    kind: 'external::annotation',
    data: () => true
  })
  const extended = schema.extend({ definitions: [annotation] })
  const document = createDocument({
    schema: extended,
    input: {
      source: '<annotation>',
      children: [
        {
          kind: annotation.kind,
          data: {},
          span: { start: 0, end: 12 }
        }
      ]
    }
  })

  const install = defineRenderPlugin(handlers => {
    handlers.add(annotation, (node, context) =>
      context.element('mark', {}, context.fallback(node))
    )
    handlers.replace(definitions.Strong, (_node, context) =>
      context.element('b', {}, context.renderChildren())
    )
  })

  const view = createHtmlRenderer({ plugins: [install] })
  const bold = parser.parseInline('**bold**')
  expect(() => view.render(bold)).toThrow(/schema/)
  expect(view.render(bold.withSchema(extended))).toBe('<b>bold</b>')
  expect(view.render(document)).toBe('<mark>&lt;annotation&gt;</mark>')

  const messages = createMessageView({
    origin: 'https://q.example.test',
    renderers: createMessageRenderers({
      plugins: {
        standard: [install],
        condensed: [
          defineRenderPlugin(handlers =>
            handlers.add(annotation, (node, context) => context.fallback(node))
          )
        ]
      }
    })
  })

  const prepared = messages.prepare(document)

  expect(prepared.renderStandard()).toBe('<mark>&lt;annotation&gt;</mark>')
  expect(prepared.renderCondensed()).toBe('&lt;annotation&gt;')
})

test('configuration rejects ambiguous handlers and closes after setup', () => {
  const text = definitions.Text
  const other = defineNode({ kind: text.kind, data: () => true })
  const base = defineRenderPlugin(handlers =>
    handlers.add(text, node => node.data.value)
  )
  const otherPlugin = defineRenderPlugin(handlers =>
    handlers.replace(other, () => '')
  )
  expect(() => createRenderer([base, base])).toThrow(/Duplicate handler/)
  expect(() => createRenderer([base, otherPlugin])).toThrow(
    /Conflicting node definition/
  )

  let captured!: RenderHandlers
  const wrappers = defineRenderPlugin(handlers => {
    captured = handlers
    handlers.wrap(text, (_node, _context, next) =>
      html.fragment('(', next(), ')')
    )
    handlers.wrap(text, (_node, _context, next) =>
      html.fragment('[', next(), ']')
    )
  })

  expect(() => createRenderer(wrappers)).toThrow(/Missing handler/)
  const view = createRenderer([wrappers, base])
  expect(() => captured.replace(text, () => '')).toThrow(/finished/)
  expect(view.render(parser.parseInline('x'))).toBe('[(x)]')
})

test('custom HTML handlers escape text attributes and preserve rendered children', () => {
  const view = createRenderer([
    common.createHtmlPlugin({ rawHtml: 'escape' }),
    defineRenderPlugin(handlers => {
      handlers.replace(definitions.Strong, (_node, context) =>
        context.element('b', { title: '"<&' }, context.renderChildren())
      )
    })
  ])

  expect(view.render(parser.parseInline('**<x>**'))).toBe(
    '<b title="&quot;&lt;&amp;">&lt;x&gt;</b>'
  )

  const invalid = createHtmlRenderer({
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.replace(definitions.Strong, () => [] as unknown as string)
      })
    ]
  })

  expect(() => invalid.render(parser.parse('**x**'))).toThrow(
    /Html or a string/
  )
  expect(view.render(parser.parseInline('**x**'))).toContain('<b')
})

test('fallback replacement keeps other extensions and does not require a store', () => {
  const view = createHtmlRenderer({
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.replace(traqDefinitions.Stamp, (node, context) =>
          context.fallback(node)
        )
      })
    ]
  })

  expect(view.render(parser.parse(':stamp: ==marked=='))).toBe(
    '<p>:stamp: <mark>marked</mark></p>\n'
  )

  const source = '!{"type":"user","id":"u","raw":"@user"}'
  expect(createHtmlRenderer().render(parser.parse(source))).toBe(
    '<p>@user</p>\n'
  )
})

test('empty renderers escape source without implicitly enabling CommonMark', () => {
  const view = createRenderer(() => {})
  expect(view.render(parser.parse('**bold**'))).toBe('**bold**')
  const source = '<script>日本語</script>'
  const document = createDocument({
    schema: createDocumentSchema().withUnknownNodes(),
    input: {
      source,
      children: [
        {
          kind: 'unknown',
          data: {},
          span: { start: 0, end: new TextEncoder().encode(source).length }
        }
      ]
    }
  })

  expect(view.render(document)).toBe('&lt;script&gt;日本語&lt;/script&gt;')
})

test('tight lists preserve paragraphs owned by blockquotes and nested loose lists', () => {
  const md = new MarkdownIt()
  const local = commonParser()

  try {
    const view = common.createHtmlRenderer()

    for (const source of [
      '- one\n- two',
      '- one\n\n- two',
      '- outer\n  - inner\n\n  - loose',
      '- outer\n  > quote',
      '1. parent\n   - child\n     > quote',
      '- **strong**\n\n  paragraph',
      '> - parent\n    - child',
      '> - 親\r\n\t- 子',
      '> - parent\n    1. child',
      '> - parent\n>   - child',
      '> paragraph\n7. item\nnext',
      '> paragraph\n> 7. item',
      'paragraph\n7. item',
      '- example\n  ```\n  code\n  ```\n  explanation',
      '- example\n  ```\n  code\n  ```\n\n  explanation',
      '1. parent\n   - first\n   - example\n     ```\n     code\n     ```\n     explanation\n\n2. next',
      '- parent\n  - child\n   ```\n   code\n  ```\n  explanation',
      '- parent\n  - child\n\n  explanation'
    ]) {
      expect(view.render(local.parse(source))).toBe(md.render(source))
    }
  } finally {
    local.dispose()
  }
})

test('CommonMark owns link policy and rejects malformed known payloads', () => {
  const view = common.createHtmlRenderer({ validateLink: () => false })

  expect(view.render(parser.parse('[link](https://example.com)'))).toBe(
    '<p>link</p>\n'
  )

  expect(view.render(parser.parseInline('[link](https://example.com)'))).toBe(
    'link'
  )

  const link = parser.parseInline('[label](https://example.com)')
  const root = link.children[0]!
  if (root.kind !== names.Link) throw new Error('Expected link')

  const destination = { ...root.data.destination, url: 'javascript:alert(1)' }
  const unsafe = { ...root, data: { ...root.data, destination } }
  const renderer = common.createHtmlRenderer()

  expect(
    renderer.render(
      createDocument({
        schema,
        input: { source: link.source.text, children: [unsafe] }
      })
    )
  ).toBe('label')

  const heading = parser.parse('# title')
  const title = heading.children[0]!
  expect(title.kind).toBe(names.Heading)
  const forged = { ...title, data: { level: '1 onclick="alert(1)"' } }

  expect(() =>
    createDocument({
      schema,
      input: { source: heading.source.text, children: [forged] }
    })
  ).toThrow(/Invalid node payload/)
})

test('default link policy allows communication and location schemes while retaining rejected labels', () => {
  const view = common.createHtmlRenderer()
  const commonmark = commonParser()

  try {
    for (const source of [
      '[電話](tel:+819012345678)',
      '[SMS](sms:+819012345678)',
      '[位置](geo:35.6812,139.7671)'
    ]) {
      expect(view.render(commonmark.parseInline(source))).toMatch(/^<a href=/)
    }

    expect(view.render(commonmark.parseInline('<hoge:hoge>'))).toBe('hoge:hoge')

    expect(view.render(commonmark.parseInline('日本語 <hoge:a&b>'))).toBe(
      '日本語 hoge:a&amp;b'
    )

    expect(view.render(commonmark.parseInline('[説明](hoge:target)'))).toBe(
      '説明'
    )

    expect(view.render(commonmark.parseInline('[x](javascript:alert)'))).toBe(
      'x'
    )

    expect(view.render(commonmark.parseInline('![x](tel:+819012345678)'))).toBe(
      '<a href="tel:+819012345678">x</a>'
    )
  } finally {
    commonmark.dispose()
  }
})

test('direct HTML rendering escapes attributes, image text, and fence info', () => {
  const parser = commonParser()
  const view = common.createHtmlRenderer({ linkAttributes: { title: '"<&' } })

  expect(view.render(parser.parseInline('[x](/url)'))).toBe(
    '<a href="/url" title="&quot;&lt;&amp;">x</a>'
  )

  expect(() =>
    common.createHtmlRenderer({ linkAttributes: { 'x onclick': 'bad' } })
  ).toThrow(/Invalid HTML attribute/)

  expect(
    view.render(parser.parseInline('![**bold** `code` &quot;](/image)'))
  ).toBe('<img src="/image" alt="bold code &quot;">')

  expect(view.render(parser.parse('```a\\+b&quot;\n<&\n```'))).toBe(
    '<pre><code class="language-a+b&quot;">&lt;&amp;\n</code></pre>\n'
  )

  const extended = createHtmlRenderer({ images: { validate: () => true } })

  expect(extended.render(parser.parseInline('![日本語](/image)'))).toBe(
    '<img src="/image" alt="日本語">'
  )
})

test('highlighting escapes the pre class and applies plugins to the main element', () => {
  const renderer = createHtmlRenderer({
    code: { highlight: createHighlighter({ preClass: 'code" data-x="value' }) },
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.attributes(definitions.CodeBlock, { class: 'copyable' })
      })
    ]
  })

  expect(renderer.render(parser.parse('```text\n<&\n```'))).toBe(
    '<pre class="code&quot; data-x=&quot;value copyable"><code class="lang-text">&lt;&amp;\n</code></pre>\n'
  )
})

test('a highlighter supplies content and a replacement controls the whole code block', () => {
  const document = parser.parse('```text\nsource\n```')

  const content = common.createHtmlRenderer({
    highlight: () => ({ content: '<script>', caption: '<&', language: 'a"b' })
  })

  expect(content.render(document)).toBe(
    '<pre><cite>&lt;&amp;</cite><code class="lang-a&quot;b">&lt;script&gt;</code></pre>\n'
  )

  const block = createHtmlRenderer({
    plugins: [
      defineRenderPlugin(handlers => {
        handlers.replace(definitions.CodeBlock, (_node, ctx) =>
          ctx.element('pre', {}, 'custom')
        )
      })
    ]
  })

  expect(block.render(document)).toBe('<pre>custom</pre>')
})
