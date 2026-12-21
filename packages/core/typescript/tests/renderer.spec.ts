import {
  type RenderHandlers,
  type RenderPlugin,
  createRenderer
} from '@traq-flavored-markdown/core/renderer'
import {
  Document,
  DocumentSchema,
  defineNode
} from '@traq-flavored-markdown/core/spi'
import { expect, test } from 'bun:test'

const text = defineNode<{ kind: 'text'; data: string }>(
  'text',
  value => typeof value === 'string'
)
const schema = new DocumentSchema([text])
const raw = {
  source: '<x>',
  children: [{ kind: 'text', span: { start: 0, end: 3 }, data: '<x>' }]
}
const document = schema.createDocument(raw)
const basic: RenderPlugin = handlers =>
  handlers.add(text, (node, context) => context.escape(node.data))

test('plugins configure independent renderers and wrappers delegate to the previous handler', () => {
  const plain = createRenderer(basic)
  const custom = createRenderer(handlers => {
    basic(handlers)
    handlers.replace(text, (_node, ctx) => ctx.escape('updated &'))
    handlers.wrap(text, (_node, _ctx, next) => '<span>' + next() + '</span>')
    handlers.wrap(text, (_node, _ctx, next) => '<b>' + next() + '</b>')
  })

  expect(custom.render(document)).toBe('<b><span>updated &amp;</span></b>')
  expect(plain.render(document)).toBe('&lt;x&gt;')
  expect(plain.render(document)).toBe('&lt;x&gt;')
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
      handlers.replace(
        defineNode('text', () => true),
        () => ''
      )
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

test('fallback receives escaped original source and rendering requires a validated contract', () => {
  const fallback = createRenderer(
    () => undefined,
    value => '[' + value + ']'
  )
  expect(fallback.render(new Document(raw))).toBe('[&lt;x&gt;]')
  expect(() => createRenderer(basic).render(new Document(raw))).toThrow(
    /requires a document schema/
  )
  expect(() => createRenderer(basic).render(raw as never)).toThrow(/validated/)
  expect(() =>
    createRenderer(handlers => handlers.add(text, () => 42 as never)).render(
      document
    )
  ).toThrow(/HTML strings/)
  expect(() =>
    createRenderer(
      () => undefined,
      () => 42 as never
    ).render(document)
  ).toThrow(/HTML string/)
})
