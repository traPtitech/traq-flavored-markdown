import { expect, test } from 'bun:test'

import { planProfileBindings } from './generate-bindings.ts'

const core = { plugin: 'commonmark/core' }
const profiles = {
  minimal: { order: 'example', plugins: [core] },
  commonmark: {
    order: 'commonmark',
    plugins: [core, { plugin: 'commonmark/html' }]
  },
  v1: {
    order: 'example',
    plugins: [core, { plugin: 'extra/test', variant: 'alternate' }]
  }
}

test('all hosts use the resolved orders, plugin keys and explicit choices', () => {
  const { outputs } = planProfileBindings(profiles)
  const go = outputs.get('packages/profiles/traq/go/generated_recipes.go')
  const ts = outputs.get(
    'packages/profiles/traq/typescript/src/generated/recipes.ts'
  )
  const kotlin = [...outputs.values()].find(output =>
    output.path.endsWith('/GeneratedRecipes.kt')
  )

  for (const [name, recipe] of Object.entries(profiles)) {
    expect(ts?.source).toContain(
      `export const ${name} = Grammar.of("${recipe.order}", ...${JSON.stringify(recipe.plugins)})`
    )
    expect(kotlin?.source).toContain(
      `val ${name} = Grammar.of(\n    "${recipe.order}",`
    )
  }

  expect(kotlin?.source).toContain('Plugin("extra/test", "alternate")')
  expect(go?.source).toContain('var minimalGrammar = mustGrammar(\n"example",')
  expect(go?.source).toContain(
    'var commonMarkGrammar = mustGrammar(\n"commonmark",'
  )
  expect(go?.source).toContain('var v1Grammar = mustGrammar(\n"example",')
  expect(go?.source).toContain(
    'markdown.Plugin("extra/test").Variant("alternate")'
  )
})

test('rejects incomplete or noncanonical profiles before emitting bindings', () => {
  expect(() => planProfileBindings({ v1: profiles.v1 })).toThrow('minimal')
  expect(() => planProfileBindings({ ...profiles, other: {} })).toThrow('other')

  for (const plugins of [
    [core, core],
    [{ plugin: 'z' }, core],
    [{ plugin: 'test', variant: 2 }]
  ]) {
    expect(() =>
      planProfileBindings({ ...profiles, v1: { order: 'example', plugins } })
    ).toThrow('v1.plugins')
  }
})
