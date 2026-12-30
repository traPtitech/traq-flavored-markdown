import { createDocumentSchema, defineNode } from '@traq-flavored-markdown/core'
import {
  type RenderHandlers,
  type RenderPlugin,
  createRenderer,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import { createDocument } from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

const opaqueSchema = createDocumentSchema().withUnknownNodes()

const text = defineNode({
  kind: 'text',
  data: value => typeof value === 'string'
})
const schema = createDocumentSchema({ definitions: [text] })
const raw = {
  source: '<x>',
  children: [{ kind: 'text', span: { start: 0, end: 3 }, data: '<x>' }]
}
const document = createDocument({ schema, input: raw })
const basic: RenderPlugin = handlers => handlers.add(text, node => node.data)

test('plugins configure independent renderers and wrappers delegate to the previous handler', () => {
  const plain = createRenderer(basic)
  const custom = createRenderer(handlers => {
    basic(handlers)
    handlers.replace(text, () => 'updated &')
    handlers.wrap(text, (_node, _ctx, next) => html.element('span', {}, next()))
    handlers.wrap(text, (_node, _ctx, next) => html.element('b', {}, next()))
  })

  expect(custom.render(document)).toBe('<b><span>updated &amp;</span></b>')
  expect(plain.render(document)).toBe('&lt;x&gt;')
  expect(plain.render(document)).toBe('&lt;x&gt;')
})

test('defined plugins snapshot changes and replay them against each target', () => {
  let retained!: RenderHandlers
  const attributes = { class: 'original' }
  const plugin = defineRenderPlugin(handlers => {
    retained = handlers
    handlers.wrap(text, (_node, ctx, next) => ctx.element('b', {}, next()))
    handlers.attributes(text, attributes)
  })

  attributes.class = 'updated'
  expect(() => retained.replace(text, () => '')).toThrow(/finished/)
  expect(() => createRenderer(plugin)).toThrow(/Missing/)

  for (const value of ['standard', 'condensed']) {
    const renderer = createRenderer(handlers => {
      handlers.add(text, () => value)
      plugin(handlers)
    })

    expect(renderer.render(document)).toBe(`<b class="original">${value}</b>`)
  }

  expect(() =>
    defineRenderPlugin(handlers => {
      retained = handlers
      throw new Error('abort')
    })
  ).toThrow('abort')
  expect(() => basic(retained)).toThrow(/finished/)
})

test('configuration closes even on errors and enforces handler identity', () => {
  let retained!: RenderHandlers
  const renderer = createRenderer(handlers => {
    basic(handlers)
    retained = handlers
  })
  expect(() => retained.replace(text, () => '')).toThrow(/finished/)
  expect(() =>
    createRenderer(handlers => {
      basic(handlers)
      basic(handlers)
    })
  ).toThrow(/Duplicate/)
  expect(() =>
    createRenderer(handlers => handlers.replace(text, () => ''))
  ).toThrow(/Missing/)
  expect(() =>
    createRenderer(handlers => handlers.wrap(text, () => ''))
  ).toThrow(/Missing/)
  expect(() =>
    createRenderer(handlers => {
      basic(handlers)
      handlers.replace(defineNode({ kind: 'text', data: () => true }), () => '')
    })
  ).toThrow(/Conflicting/)
  expect(() =>
    createRenderer(handlers => {
      retained = handlers
      throw new Error('abort')
    })
  ).toThrow('abort')
  expect(() => basic(retained)).toThrow(/finished/)
  expect(renderer.render(document)).toBe('&lt;x&gt;')
})

test('fallback text is escaped once and rendering requires a validated contract', () => {
  const fallback = createRenderer(
    () => undefined,
    value => '[' + value + ']'
  )
  expect(
    fallback.render(createDocument({ input: raw, schema: opaqueSchema }))
  ).toBe('[&lt;x&gt;]')
  expect(() =>
    createRenderer(basic).render(
      createDocument({ input: raw, schema: opaqueSchema })
    )
  ).toThrow(/requires a document schema/)
  expect(() => createRenderer(basic).render(raw as never)).toThrow(/validated/)
  expect(() =>
    createRenderer(handlers => handlers.add(text, () => 42 as never)).render(
      document
    )
  ).toThrow(/Html or a string/)
  expect(() =>
    createRenderer(
      () => undefined,
      () => 42 as never
    ).render(document)
  ).toThrow(/Html or a string/)
})

test('text, attributes and separators are escaped once when composing trusted fragments', () => {
  const renderer = createRenderer(handlers => {
    handlers.add(text, (node, ctx) =>
      html.fragment(
        ctx.element(
          'b',
          { title: '"<&', hidden: true, skip: false, missing: null },
          node.data
        ),
        html.join([html.raw('<br>'), '<b>'], '<&')
      )
    )
  })

  expect(
    renderer.render(document, {
      roots: [document.nodeAt(0), document.nodeAt(0)],
      rootSeparator: '<>'
    })
  ).toBe(
    Array(2)
      .fill(
        '<b title="&quot;&lt;&amp;" hidden>&lt;x&gt;</b><br>&lt;&amp;&lt;b&gt;'
      )
      .join('&lt;&gt;')
  )
  expect(() => html.element('b onclick', {})).toThrow(/element name/)
  expect(() => html.element('b', { 'x"': 1 })).toThrow(/attribute name/)
  expect(() => html.fragment({} as never)).toThrow(/Html or a string/)
  expect(() => String(html.fragment('x'))).toThrow(/fragment/)
})

test('attribute plugins extend the main element in registration order and leave wrappers alone', () => {
  const renderer = createRenderer(handlers => {
    handlers.add(text, (node, ctx) =>
      ctx.element('a', { class: 'base', href: '#id' }, node.data)
    )
    handlers.attributes(text, { class: 'first', HREF: '#id' })
    handlers.wrap(text, (_node, _ctx, next) =>
      html.element('strong', {}, next())
    )
    handlers.attributes(text, (node, ctx) => ({
      CLASS: 'last',
      title: node.data,
      'data-index': ctx.index
    }))
  })

  expect(renderer.render(document)).toBe(
    '<strong><a class="base first last" href="#id" title="&lt;x&gt;" data-index="0">&lt;x&gt;</a></strong>'
  )

  const nested = createRenderer(handlers => {
    handlers.add(text, (_node, ctx) =>
      ctx.element('b', {}, String(ctx.ancestors.length))
    )
    handlers.attributes(text, (_node, ctx) => ({
      title: ctx.document.source.text
    }))
    handlers.attributes(text, { class: 'extra' })
  })

  expect(nested.render(document)).toBe(
    '<b title="&lt;x&gt;" class="extra">0</b>'
  )

  const image = (src: string) =>
    createRenderer(handlers => {
      handlers.add(text, (_node, ctx) =>
        ctx.voidElement('img', { src: 'logo' }, true)
      )
      handlers.attributes(text, { SRC: src, class: 'icon' })
    })

  expect(image('logo').render(document)).toBe('<img src="logo" class="icon" />')
  expect(() => image('other').render(document)).toThrow(
    /Conflicting HTML attribute/
  )
})
