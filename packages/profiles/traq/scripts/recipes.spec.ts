import { expect, test } from 'bun:test'

import { planProfileBindings } from './generate-bindings.ts'

test('all hosts use the resolved plugin order and variants', () => {
  const recipe = {
    order: 'example',
    plugins: [{ plugin: 'first' }, { plugin: 'second', variant: 'alternate' }]
  }
  const { outputs } = planProfileBindings(recipe)
  const go = outputs.get('packages/profiles/traq/go/v1.json')
  const ts = outputs.get(
    'packages/profiles/traq/typescript/src/generated/recipe.ts'
  )
  const kotlin = [...outputs.values()].find(output =>
    output.path.endsWith('/GeneratedRecipe.kt')
  )

  expect(JSON.parse(go!.source)).toEqual(recipe)
  expect(ts?.source).toContain(
    `Grammar.of("example", ...${JSON.stringify(recipe.plugins)})`
  )
  expect(kotlin?.source).toContain(
    '    "example",\n    Plugin("first"),\n    Plugin("second", "alternate"),'
  )
})

test('rejects malformed resolved profiles before emitting host code', () => {
  expect(() =>
    planProfileBindings({
      order: 'example',
      plugins: [{ plugin: 'test', variant: 2 }]
    })
  ).toThrow('variant')
})
