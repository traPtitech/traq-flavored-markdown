import { defineVariant } from '@traq-flavored-markdown/core'
import { names } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { syntax as commonmark } from '@traq-flavored-markdown/plugin-commonmark/syntax'
import { syntax as extensions } from '@traq-flavored-markdown/plugin-extensions/syntax'
import { syntax as traq } from '@traq-flavored-markdown/plugin-traq/syntax'
import {
  Grammar,
  ast,
  combine,
  grammarOf,
  v1
} from '@traq-flavored-markdown/traq'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import { createProcessingRuntime } from '../../../support/traq-markdown.ts'
import { presets } from './presets.ts'
import { snapshot } from './snapshot.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()
const { source, children, markers } = await file(
  new URL('../../../fixtures/traq/grammar-builder.json', import.meta.url)
).json()

test('a grammar is reusable across runtimes and detached from its wire snapshot', async () => {
  const draft = v1.without(extensions.math)
  const copy = draft.configuration()
  copy.plugins.length = 0
  copy.order = 'unknown'

  for (let index = 0; index < 2; index++) {
    using runtime = await createProcessingRuntime(bytes)
    const grammar = runtime.compile(draft)
    const parsed = grammar.withOutput(ast.withSyntax()).parseInline(source)
    expect(snapshot(parsed)).toEqual({ source, children })
    expect(parsed.syntaxFor(parsed.children[1]!)?.markers).toEqual(markers)

    const result = grammar
      .withOutput(combine({ ast, text: runtime.createPlainTextRenderer() }))
      .parseInline(source)
    expect(result.ast.children).toEqual(parsed.children)
    expect(result.text).toBe('$x$ 日')
  }
})

test('grammarOf merges repeated plugins and preserves explicit choices in any order', () => {
  const { spoiler } = traq
  const first = grammarOf(spoiler, commonmark.core, spoiler.bang, spoiler.bang)
  const second = grammarOf(spoiler.bang, spoiler, commonmark.core)
  expect(first.configuration()).toEqual(second.configuration())
  expect(first.with(spoiler).configuration()).toEqual(second.configuration())
  expect(first.order).toBe(v1.order)

  const custom = defineVariant(spoiler, 'custom')
  expect(() => grammarOf(spoiler.bang, custom)).toThrow(
    expect.objectContaining({ code: 'invalid_grammar', path: '$.plugins[1]' })
  )
  expect(() => grammarOf(custom, spoiler, spoiler.bang)).toThrow(
    expect.objectContaining({ code: 'invalid_grammar', path: '$.plugins[2]' })
  )
  expect(first.with(custom).configuration()).toEqual(
    grammarOf(commonmark.core, custom).configuration()
  )
  expect(first.without(spoiler).with(spoiler).configuration()).toEqual(
    grammarOf(commonmark.core, spoiler).configuration()
  )
})

test('the CommonMark recipe, public plugins and Wasm catalog agree', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const plugins = Object.values(commonmark)
    .map(({ plugin }) => plugin)
    .sort()
  const exported = runtime.capabilities.catalog.pluginExports
    .filter(({ group }) => group === 'commonmark')
    .map(({ group, member }) => `${group}/${member}`)
    .sort()

  expect(exported).toEqual(plugins)

  const recipe = presets.commonmark.configuration()
  expect(recipe.plugins.map(({ plugin }) => plugin)).toEqual(plugins)

  const inherited = v1
    .configuration()
    .plugins.map(({ plugin }) => plugin)
    .filter(plugin => plugin.startsWith('commonmark/'))

  expect(inherited).toEqual(
    plugins.filter(plugin => plugin !== commonmark.html.plugin)
  )
})

test('the heading plugin enables ATX and Setext headings independently of other syntax', async () => {
  using runtime = await createProcessingRuntime(bytes)
  const core = grammarOf(commonmark.core)
  const withoutHeadings = v1.without(commonmark.heading)
  const sample = '## ATX\n\nSetext\n===\n'

  for (const grammar of [core, withoutHeadings]) {
    using compiled = runtime.compile(grammar)
    using parser = compiled.withOutput(ast)
    expect(parser.parse(sample).children.map(node => node.kind)).toEqual([
      names.Paragraph,
      names.Paragraph
    ])
  }

  const restored = withoutHeadings.with(commonmark.heading)
  expect(restored.configuration()).toEqual(v1.configuration())

  for (const grammar of [core.with(commonmark.heading), restored]) {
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
  const core = grammarOf(commonmark.core)
  const link = '[label](/page)'
  const image = '![a [nested] label](/image)'

  using links = runtime.compile(core.with(commonmark.link))
  using linkParser = links.withOutput(ast)
  expect(linkParser.parseInline(link).children[0]?.kind).toBe(names.Link)
  expect(
    linkParser.parseInline(image).children.map(node => node.kind)
  ).not.toContain(names.Image)

  using images = runtime.compile(core.with(commonmark.image))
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

  const custom = grammarOf(extensions.table, extensions.math, commonmark.core)
  const reordered = grammarOf(
    commonmark.core,
    extensions.math,
    extensions.table
  )
  const sample = 'a | b\n--- | ---\n$x$ | y\n'
  const expected = snapshot(runtime.compile(v1).withOutput(ast).parse(sample))

  for (const grammar of [restored, custom, reordered]) {
    using compiled = runtime.compile(grammar)
    expect(snapshot(compiled.withOutput(ast).parse(sample))).toEqual(expected)
  }

  expect(
    Grammar.of('commonmark', commonmark.core).with(commonmark.html).order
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
    [Grammar.of('missing', commonmark.core), '$.order'],
    [grammarOf({ plugin: 'missing' }), '$.plugins[0]'],
    [
      grammarOf(commonmark.core, defineVariant(traq.spoiler, 'pipe')),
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
