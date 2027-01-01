import { defineVariant } from '@traq-flavored-markdown/core'
import { names } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { syntax as commonmarkSyntax } from '@traq-flavored-markdown/plugin-commonmark/syntax'
import { syntax as extensions } from '@traq-flavored-markdown/plugin-extensions/syntax'
import { syntax as traq } from '@traq-flavored-markdown/plugin-traq/syntax'
import {
  Grammar,
  ast,
  combine,
  commonmark,
  grammarOf,
  minimal,
  plainText,
  v1
} from '@traq-flavored-markdown/traq'
import { expect, test } from 'bun:test'

import extensionCases from '../../../fixtures/traq/traq-v1-extensions.json' with { type: 'json' }
import { createProcessingRuntime } from '../../../support/traq-markdown.ts'
import { wasmBytes as bytes } from './artifact.ts'
import { snapshot } from './snapshot.ts'

const { source, children, markers } = await Bun.file(
  new URL('../../../fixtures/traq/grammar-builder.json', import.meta.url)
).json()

test('a grammar is reusable across runtimes and detached from its wire snapshot', async () => {
  const original = v1.configuration()
  const draft = v1.without(extensions.math)
  const copy = draft.configuration()
  copy.plugins.length = 0
  copy.order = 'unknown'
  expect(v1.configuration()).toEqual(original)

  for (let index = 0; index < 2; index++) {
    using runtime = await createProcessingRuntime(bytes)
    const grammar = runtime.compile(draft)
    const parsed = grammar.withOutput(ast.withSyntax()).parseInline(source)
    expect(snapshot(parsed)).toEqual({ source, children })
    expect(parsed.syntaxFor(parsed.children[1]!)?.markers).toEqual(markers)

    const result = grammar
      .withOutput(combine({ ast, text: plainText() }))
      .parseInline(source)
    expect(result.ast.children).toEqual(parsed.children)
    expect(result.text).toBe('$x$ 日')
  }
})

test('spoiler options distinguish the default from an explicit delimiter', () => {
  expect(traq.spoiler()).toEqual({ plugin: 'traq/spoiler' })
  expect(traq.spoiler({})).toEqual(traq.spoiler())
  expect(traq.spoiler({ delimiter: '!!' })).toEqual({
    plugin: 'traq/spoiler',
    variant: 'bang'
  })

  expect(() => {
    // @ts-expect-error JavaScript callers can supply an unsupported delimiter.
    traq.spoiler({ delimiter: '||' })
  }).toThrow(TypeError)
})

test('grammarOf merges repeated plugins and preserves explicit choices in any order', () => {
  const spoiler = traq.spoiler()
  const bang = traq.spoiler({ delimiter: '!!' })
  const first = grammarOf(spoiler, commonmarkSyntax.core, bang, bang)
  const second = grammarOf(bang, spoiler, commonmarkSyntax.core)
  expect(first.configuration()).toEqual(second.configuration())
  expect(first.configuration()).toEqual(minimal.with(bang).configuration())
  expect(first.with(spoiler).configuration()).toEqual(second.configuration())
  expect(first.order).toBe(v1.order)

  const custom = defineVariant(spoiler, 'custom')
  expect(() => grammarOf(bang, custom)).toThrow(
    expect.objectContaining({ code: 'invalid_grammar', path: '$.plugins[1]' })
  )
  expect(() => grammarOf(custom, spoiler, bang)).toThrow(
    expect.objectContaining({ code: 'invalid_grammar', path: '$.plugins[2]' })
  )
  expect(first.with(custom).configuration()).toEqual(
    grammarOf(commonmarkSyntax.core, custom).configuration()
  )
  expect(first.without(spoiler).with(spoiler).configuration()).toEqual(
    grammarOf(commonmarkSyntax.core, spoiler).configuration()
  )
})

test('grammar construction and derivation require nonempty keys', () => {
  for (const selection of [{ plugin: '' }, { plugin: 'custom', variant: '' }]) {
    expect(() => Grammar.of('example', selection)).toThrow(/keys/)
    expect(() => minimal.with(selection)).toThrow(/keys/)
  }

  expect(() => Grammar.of('')).toThrow(/rule order/)
  expect(() => minimal.withOrder('')).toThrow(/rule order/)
})

test('grammar keys must be valid Unicode before compilation', () => {
  const invalid = '\ud800'
  expect(() => minimal.withOrder(invalid)).toThrow(/rule order/)
  expect(() => Grammar.of('test', { plugin: invalid })).toThrow(/keys/)
  expect(() => minimal.with({ plugin: 'test', variant: invalid })).toThrow(
    /keys/
  )
  expect(Grammar.of('😀', { plugin: '😀' }).order).toBe('😀')
})

test('the order diagnostic identifies the selected plugin and its missing rule', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const extended = commonmark.with(extensions.math)
  const index = extended
    .configuration()
    .plugins.findIndex(item => item.plugin === extensions.math.plugin)

  expect(() => runtime.compile(extended)).toThrow(
    expect.objectContaining({
      code: 'invalid_grammar',
      path: `$.plugins[${index}]`,
      message: expect.stringMatching(
        /extensions\/math\/.+required by extensions\/math in order commonmark/
      )
    })
  )

  using compiled = runtime.compile(extended.withOrder(v1.order))
  using parser = compiled.withOutput(ast)
  expect(parser.parseInline('$x$').children[0]?.kind).toContain('math')
  expect(extended.order).toBe('commonmark')
})

test('generated plugin selections match the public runtime catalog', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const plugins = [
    ...Object.values(commonmarkSyntax),
    ...Object.values(extensions),
    ...Object.values(traq)
  ].map(
    selection =>
      (typeof selection === 'function' ? selection() : selection).plugin
  )

  const exported = runtime.capabilities.catalog.pluginExports.map(
    ({ group, member }) => `${group}/${member}`
  )

  expect(exported.sort()).toEqual(plugins.sort())
})

test('bundled grammars select the intended CommonMark plugins and rule orders', () => {
  expect(minimal.configuration()).toEqual({
    order: 'traq/v1',
    plugins: [commonmarkSyntax.core]
  })

  const plugins = Object.values(commonmarkSyntax)
    .map(({ plugin }) => plugin)
    .sort()

  expect(commonmark.configuration()).toEqual({
    order: 'commonmark',
    plugins: plugins.map(plugin => ({ plugin }))
  })
  expect(v1.order).toBe('traq/v1')

  const inherited = v1
    .configuration()
    .plugins.map(({ plugin }) => plugin)
    .filter(plugin => plugin.startsWith('commonmark/'))

  expect(inherited).toEqual(
    plugins.filter(plugin => plugin !== commonmarkSyntax.html.plugin)
  )
})

test('the heading plugin enables ATX and Setext headings independently of other syntax', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const withoutHeadings = v1.without(commonmarkSyntax.heading)
  const sample = '## ATX\n\nSetext\n===\n'

  for (const grammar of [minimal, withoutHeadings]) {
    using compiled = runtime.compile(grammar)
    using parser = compiled.withOutput(ast)
    expect(parser.parse(sample).children.map(node => node.kind)).toEqual([
      names.Paragraph,
      names.Paragraph
    ])
  }

  const restored = withoutHeadings.with(commonmarkSyntax.heading)
  expect(restored.configuration()).toEqual(v1.configuration())

  for (const grammar of [
    minimal.with(commonmarkSyntax.heading),
    commonmark,
    v1,
    restored
  ]) {
    using compiled = runtime.compile(grammar)
    using parser = compiled.withOutput(ast)
    expect(
      parser.parse(sample).children.map(({ kind, data }) => [kind, data])
    ).toEqual([
      [names.Heading, { level: 2 }],
      [names.Heading, { level: 1 }]
    ])
  }
})

test('links and images can be selected separately', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const link = '[label](/page)'
  const image = '![a [nested] label](/image)'

  using links = runtime.compile(minimal.with(commonmarkSyntax.link))
  using linkParser = links.withOutput(ast)
  expect(linkParser.parseInline(link).children[0]?.kind).toBe(names.Link)
  expect(
    linkParser.parseInline(image).children.map(node => node.kind)
  ).not.toContain(names.Image)

  using images = runtime.compile(minimal.with(commonmarkSyntax.image))
  using imageParser = images.withOutput(ast)
  expect(imageParser.parseInline(link).children.map(node => node.kind)).toEqual(
    [names.Text]
  )
  expect(
    imageParser.parseInline(image).children.map(node => node.kind)
  ).toEqual([names.Image])
})

test('plugins regain their profile precedence when selected again', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const restored = v1
    .without(extensions.table)
    .without(extensions.math)
    .with(extensions.math)
    .with(extensions.table)

  expect(restored.configuration()).toEqual(v1.configuration())

  const custom = grammarOf(
    extensions.table,
    extensions.math,
    commonmarkSyntax.emphasis,
    commonmarkSyntax.core
  )
  const reordered = grammarOf(
    commonmarkSyntax.core,
    commonmarkSyntax.emphasis,
    extensions.math,
    extensions.table
  )
  const table = extensionCases.find(item => item.name === 'table')
  if (!table) throw new Error('Missing table fixture')

  for (const grammar of [v1, restored, custom, reordered]) {
    using compiled = runtime.compile(grammar)
    using parser = compiled.withOutput(ast)

    expect(snapshot(parser.parse(table.source))).toEqual(
      table.expected.block.Ok
    )
  }

  expect(
    Grammar.of('commonmark', commonmarkSyntax.core).with(commonmarkSyntax.html)
      .order
  ).toBe('commonmark')
})

test('the catalog reports available orders and variants, with precise errors for unknown choices', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const catalog = runtime.capabilities.catalog
  expect(catalog.orders).toContain(v1.order)
  const spoiler = catalog.pluginExports.find(
    ({ group, member }) => group === 'traq' && member === 'spoiler'
  )
  expect(spoiler?.variants).toEqual(['bang'])
  catalog.plugins.length = 0
  expect(runtime.capabilities.catalog.plugins.length).toBeGreaterThan(0)

  for (const [grammar, path] of [
    [Grammar.of('missing', commonmarkSyntax.core), '$.order'],
    [grammarOf({ plugin: 'missing' }), '$.plugins[0]'],
    [
      grammarOf(commonmarkSyntax.core, defineVariant(traq.spoiler(), 'pipe')),
      '$.plugins[1]'
    ]
  ] as const) {
    let failure: unknown
    try {
      runtime.compile(grammar)
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({
      code: 'invalid_grammar',
      operation: 'compile',
      path
    })
  }
})
