import { expect, test } from 'bun:test'

import { planProfileBindings } from './generate-bindings.ts'
import { deriveRecipe } from './recipes.ts'

test('Rust and Go embed the same expanded traQ v1 recipe', () => {
  const { outputs } = planProfileBindings()
  const rust = outputs.get(
    'packages/profiles/traq/crates/features/src/generated/v1.json'
  )
  const go = outputs.get('packages/profiles/traq/go/v1.json')

  expect(rust?.source).toBe(go?.source)
  expect(JSON.parse(rust!.source)).toEqual({
    order: 'traq/v1',
    plugins: [
      { plugin: 'commonmark/core' },
      { plugin: 'extensions/table' },
      { plugin: 'extensions/math' },
      { plugin: 'extensions/strikethrough' },
      { plugin: 'extensions/mark' },
      { plugin: 'traq/spoiler', variant: 'bang' },
      { plugin: 'traq/references' },
      { plugin: 'traq/stamp' },
      { plugin: 'extensions/linkify' },
      { plugin: 'traq/spacing' }
    ]
  })
})

const spoiler = { plugin: 'traq/spoiler' }
const bang = { ...spoiler, variant: 'bang' }
const stamp = { plugin: 'traq/stamp' }
const base = { order: 'base', plugins: [bang, stamp] }

test('a variant changes in place and remains selected when omitted', () => {
  const alternate = { ...spoiler, variant: 'alternate' }
  const changed = deriveRecipe(base, { order: 'changed', with: [alternate] })
  const inherited = deriveRecipe(changed, {
    order: 'inherited',
    with: [spoiler]
  })

  expect(inherited).toEqual({ order: 'inherited', plugins: [alternate, stamp] })
  expect(changed).toEqual({ order: 'changed', plugins: [alternate, stamp] })
  expect(base.plugins).toEqual([bang, stamp])
})

test('removing a plugin also drops its inherited variant', () => {
  const removed = deriveRecipe(base, {
    order: 'removed',
    without: [spoiler.plugin]
  })
  const restored = deriveRecipe(removed, { order: 'restored', with: [spoiler] })

  expect(restored.plugins).toEqual([stamp, spoiler])
})

test('recipe mistakes are rejected before emitting host bindings', () => {
  expect(() =>
    deriveRecipe(base, { order: 'invalid', without: ['unknown/plugin'] })
  ).toThrow(/unknown\/plugin/)

  for (const changes of [
    { with: [spoiler, bang] },
    { without: [spoiler.plugin, spoiler.plugin] },
    { without: [spoiler.plugin], with: [spoiler] }
  ]) {
    expect(() => deriveRecipe(base, { order: 'invalid', ...changes })).toThrow(
      /Duplicate.*traq\/spoiler/
    )
  }

  expect(() =>
    deriveRecipe({ ...base, plugins: [bang, spoiler] }, { order: 'invalid' })
  ).toThrow(/Duplicate.*traq\/spoiler/)
})
