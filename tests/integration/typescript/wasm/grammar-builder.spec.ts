import { syntax as commonmark } from '@traq-flavored-markdown/plugin-commonmark/syntax'
import { syntax as extensions } from '@traq-flavored-markdown/plugin-extensions/syntax'
import { Grammar } from '@traq-flavored-markdown/sdk'
import { file } from 'bun'
import { expect, test } from 'bun:test'

import {
  createProcessingRuntime,
  presets
} from '../../../support/traq-markdown.ts'
import { snapshot } from './snapshot.ts'

const bytes = await file(
  new URL(import.meta.resolve('@traq-flavored-markdown/traq/parser.wasm'))
).bytes()
const { source, children, markers } = await file(
  new URL('../../../fixtures/traq/grammar-builder.json', import.meta.url)
).json()

test('builds and processes a profile recipe with batched grammar edits', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const draft = presets.traq.v1.withoutPlugin(extensions.math)
    const parser = runtime.createParser(draft)
    const parsed = parser.parseInlineWithSyntax(source)
    expect(snapshot(parsed.document)).toEqual({ source, children })
    expect(parsed.syntax.nodes[1]?.source?.markers).toEqual(markers)
    const result = parser.processInline(source, {
      ast: doc => doc,
      text: runtime.createPlainTextRenderer().render
    })
    expect(result.ast.children).toEqual(parsed.document.children)

    const restored = runtime.createParser(draft.withPlugin(extensions.math))
    expect(restored.parseInline(source).children).toEqual(
      runtime.createParser(presets.traq.v1).parseInline(source).children
    )
    const copy = draft.configuration()
    copy.recipe.plugins.length = 0
    copy.edits.length = 0
    expect(snapshot(runtime.createParser(draft).parseInline(source))).toEqual({
      source,
      children
    })
  } finally {
    runtime.dispose()
  }
})

test('reports the failing edit and builds from catalog rules', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const catalog = runtime.capabilities.catalog
    const copy = runtime.capabilities.catalog
    copy.plugins.pop()
    expect(runtime.capabilities.catalog.plugins).toHaveLength(
      catalog.plugins.length
    )
    const common =
      catalog.plugins[
        catalog.pluginExports.find(
          plugin => plugin.group + '/' + plugin.member === commonmark.core
        )!.id
      ]!
    const math =
      catalog.plugins[
        catalog.pluginExports.find(
          plugin => plugin.group + '/' + plugin.member === extensions.math
        )!.id
      ]!
    const rule = math.rules[0]!
    const anchor = common.rules.find(
      id => catalog.rules[id]?.phase === catalog.rules[rule]?.phase
    )!
    const draft = new Grammar()
      .withPlugin(commonmark.core)
      .withPlugin(extensions.math)
      .withRuleBefore(rule, anchor)
      .withoutPlugin(extensions.math)
      .withRuleBefore(rule, anchor)

    let failure: unknown
    try {
      runtime.createParser(draft)
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({
      code: 'invalid_request',
      path: '$.edits[4]'
    })

    const orderedDraft = new Grammar()
      .withPlugin(commonmark.core)
      .withRuleOrder(common.rules)
    expect(orderedDraft.configuration()).toEqual({
      recipe: { plugins: [], before: [] },
      edits: [
        { type: 'addPlugin', plugin: commonmark.core },
        { type: 'setRuleOrder', order: common.rules }
      ]
    })

    const ordered = runtime.createParser(orderedDraft)
    expect(snapshot(ordered.parseInline(source))).toEqual({
      source,
      children
    })
  } finally {
    runtime.dispose()
  }
})

test('reports rules missing from the selected profile', async () => {
  const runtime = await createProcessingRuntime(bytes)

  try {
    const recipe = presets.traq.v1.configuration().recipe
    recipe.plugins = recipe.plugins.filter(name => name !== extensions.math)

    let failure: unknown
    try {
      runtime.createParser(new Grammar(recipe))
    } catch (error) {
      failure = error
    }

    expect(failure).toMatchObject({
      code: 'invalid_request',
      path: '$.recipe'
    })
  } finally {
    runtime.dispose()
  }
})
