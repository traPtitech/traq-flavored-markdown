import { defineVariant } from '@traq-flavored-markdown/core'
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
