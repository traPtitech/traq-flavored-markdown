import { expect, test } from 'bun:test'

import { discoverTests, suiteFor } from './suites.ts'

test('test resources are explicit across owner, runtime, compiler, and workspace suites', () => {
  expect(
    suiteFor('packages/plugins/extensions/typescript/tests/renderer.spec.ts')
  ).toBe('unit')

  expect(
    suiteFor('packages/sdk/typescript/tests/unit/source-syntax.spec.ts')
  ).toBe('unit')

  expect(
    suiteFor('packages/editor/core/typescript/tests/unit/analysis.spec.ts')
  ).toBe('unit')

  expect(
    suiteFor('packages/editor/traq/typescript/tests/unit/references.spec.ts')
  ).toBe('unit')

  expect(suiteFor('tests/integration/typescript/wasm/processing.spec.ts')).toBe(
    'wasm'
  )

  expect(suiteFor('tools/contracts/tests/contract-fields.spec.ts')).toBe('unit')
  expect(suiteFor('tools/contracts/tests/go-contract.spec.ts')).toBe('codegen')
  expect(suiteFor('tools/workspace/package-graph.spec.ts')).toBe('unit')
  expect(suiteFor('tools/workspace/go-workspace.spec.ts')).toBe('workspace')
})

test('every current test declares exactly one resource suite', () => {
  const files = discoverTests()

  for (const root of [
    'packages/',
    'tests/integration/typescript/',
    'tools/workspace/',
    'tools/contracts/'
  ]) {
    expect(files.some(file => file.startsWith(root))).toBe(true)
  }

  for (const file of files) {
    expect(() => suiteFor(file)).not.toThrow()
  }
})

test('editor test discovery separates jsdom projects from Playwright', () => {
  const files = discoverTests()

  for (const [project, suite] of [
    ['engine', 'editor'],
    ['vue', 'vue']
  ] as const) {
    const projectFiles = files.filter(file =>
      file.startsWith(`packages/editor/${project}/typescript/tests/`)
    )
    expect(projectFiles.length).toBeGreaterThan(0)

    for (const file of projectFiles) {
      expect(suiteFor(file.replaceAll('/', '\\'))).toBe(suite)
    }
  }

  expect(files.some(file => file.includes('/browser-tests/'))).toBe(false)
  expect(() => suiteFor('packages/editor/vue/untracked.test.ts')).toThrow(
    'no resource suite'
  )
})

test('new unclassified tests and overlapping declarations fail visibly', () => {
  expect(() => suiteFor('tools/workspace/new-compiler.spec.ts')).toThrow(
    'no resource suite'
  )

  expect(() =>
    suiteFor('example.spec.ts', {
      first: { include: ['*.spec.ts'] },
      second: { include: ['example.spec.ts'] }
    })
  ).toThrow('multiple resource suites')
})
