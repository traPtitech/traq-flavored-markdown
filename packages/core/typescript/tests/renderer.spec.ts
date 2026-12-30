import { createDocumentSchema, defineNode } from '@traq-flavored-markdown/core'
import {
  type RenderHandlers,
  RenderSession,
  type RenderSetup,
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
const basic: RenderSetup = handlers => handlers.add(text, node => node.data)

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

test('decorators surround the final replacement regardless of the base position', () => {
  const base = defineRenderPlugin(basic)
  const decorate = defineRenderPlugin(handlers => {
    handlers.attributes(text, { class: 'inner' })
    handlers.wrap(text, (_node, ctx, next) => ctx.element('strong', {}, next()))
  })

  const replace = defineRenderPlugin(handlers => {
    handlers.replace(text, () => 'first')
    handlers.replace(text, (_node, ctx) => ctx.element('span', {}, 'last'))
  })

  for (const plugins of [
    [base, decorate, replace],
    [replace, decorate, base]
  ]) {
    expect(createRenderer(plugins).render(document)).toBe(
      '<strong><span class="inner">last</span></strong>'
    )
  }
})

test('configuration rejects asynchronous setup and uncaptured plugin lists', () => {
  expect(() =>
    defineRenderPlugin(() => Promise.reject(new Error('async setup')))
  ).toThrow(/synchronous/)
  expect(() => createRenderer([basic as never])).toThrow(/defineRenderPlugin/)
})

test('defined plugins snapshot changes and apply them to each target', () => {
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
    const renderer = createRenderer([
      plugin,
      defineRenderPlugin(handlers => handlers.add(text, () => value))
    ])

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
  expect(() =>
    html.fragment(Promise.reject(new Error('async output')) as never)
  ).toThrow(/synchronous/)
  expect(() => html.element('b', Promise.resolve({}) as never)).toThrow(
    /synchronous/
  )
  expect(() => html.element('b', [] as never)).toThrow(/attributes/)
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

test('a view snapshots its plan and checks every change before rendering', () => {
  const session = new RenderSession(document)
  const node = document.nodeAt(0)
  const roots = [node]
  const replace = { kind: 'replaceChildren' as const, node, text: '<&>' }
  const omit = { kind: 'omit' as const, node }
  const changes = [replace]
  const view = session.view({ roots, changes })
  const renderer = createRenderer(handlers =>
    handlers.add(text, (_node, ctx) => ctx.renderChildren())
  )

  roots.length = 0
  changes.length = 0
  replace.text = 'changed'

  expect(renderer.render(view)).toBe('&lt;&amp;&gt;')
  expect(renderer.render(session.view())).toBe('')
  expect(renderer.render(view)).toBe('&lt;&amp;&gt;')
  expect(Object.isFrozen(view.roots)).toBe(true)
  expect(() => renderer.render(view as never, { roots: [] })).toThrow(
    /already has/
  )
  expect(() => renderer.render(Object.create(view))).toThrow(/validated/)

  for (const duplicate of [
    [omit, replace],
    [replace, omit],
    [omit, omit],
    [replace, replace]
  ]) {
    expect(() => session.view({ changes: duplicate })).toThrow(/Duplicate/)
  }

  expect(() =>
    session.view({ changes: [{ ...replace, text: html.raw('<b>') as never }] })
  ).toThrow(/string/)
  expect(() =>
    session.view({ changes: [{ node, kind: 'unknown' } as never] })
  ).toThrow(/Unknown/)
})

test('sessions isolate URL policy decisions and retry failed checks', () => {
  const session = new RenderSession(document)
  const first = session.view()
  const second = session.view({ roots: document.children })
  let allowed = false
  let attempts = 0

  const policy = () => {
    if (++attempts === 1) throw new Error('retry')
    return allowed
  }

  expect(() => first.allowsUrl(policy, 'a')).toThrow('retry')
  expect(second.allowsUrl(policy, 'a')).toBe(false)
  allowed = true

  expect(first.allowsUrl(policy, 'a')).toBe(false)
  expect(first.allowsUrl(() => true, 'a')).toBe(true)
  expect(first.allowsUrl(policy, 'b')).toBe(true)
  expect(new RenderSession(document).allowsUrl(policy, 'a')).toBe(true)
  expect(attempts).toBe(4)
})
