import { expect, test } from 'bun:test'

import { validateKotlinModules } from './kotlin-modules.ts'

const core = {
  name: 'core',
  directory: 'packages/core/kotlin',
  dependencies: []
}
const sdk = {
  name: 'sdk',
  directory: 'packages/sdk/kotlin',
  dependencies: ['core']
}

test('production Kotlin projects follow the workspace owner policy', () => {
  const graph = validateKotlinModules([sdk, core])
  expect(graph.order).toEqual(['core', 'sdk'])

  expect(() =>
    validateKotlinModules([
      { ...core, dependencies: ['sdk'] },
      { ...sdk, dependencies: [] }
    ])
  ).toThrow('core: disallowed owner dependency sdk')
})

test('missing or misidentified Kotlin projects fail the architecture check', () => {
  expect(() => validateKotlinModules([])).toThrow(
    'No production Kotlin modules'
  )
  expect(() => validateKotlinModules([sdk])).toThrow(
    'Unknown package dependency: core required by sdk'
  )
  expect(() =>
    validateKotlinModules([{ ...core, directory: sdk.directory }])
  ).toThrow('Unrecognized Kotlin module')
})
