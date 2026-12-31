import { expect, test } from 'bun:test'

import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { corpusRoot, packageRoot } from '../paths.ts'
import {
  createClassifier,
  discoverTests,
  groupTests,
  suiteFor
} from './discovery.ts'
import { type TestGroup, testGroups } from './suites.ts'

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

  const filesFor = groupTests(files)

  for (const group of Object.keys(testGroups) as TestGroup[]) {
    expect(filesFor(group).length).toBeGreaterThan(0)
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

  expect(suiteFor('packages/editor/vue/browser-tests/tasks.test.ts')).toBe(
    'vue-browser'
  )
  expect(suiteFor('tests/browser/gallery.browser.spec.ts')).toBe('browser')
  expect(suiteFor('tools/corpus/viewer/report.browser.spec.ts')).toBe('browser')
  expect(suiteFor('tools/corpus/viewer/DiffTable.spec.tsx')).toBe('corpus')
  expect(() => suiteFor('packages/editor/vue/untracked.test.ts')).toThrow(
    'no resource suite'
  )
})

test('new unclassified tests and overlapping declarations fail visibly', () => {
  expect(() => suiteFor('tools/workspace/new-compiler.spec.ts')).toThrow(
    'no resource suite'
  )

  const classify = createClassifier({
    first: { include: ['*.spec.ts'] },
    second: { include: ['example.spec.ts'] }
  })

  expect(() => classify('example.spec.ts')).toThrow('multiple resource suites')
})

test('an unowned test fails even when its directory has another runner', async () => {
  await withTempDirectory('test-inventory-', async root => {
    const missing = 'tools/corpus/report/unknown.browser.spec.ts'
    const unit = 'tools/workspace/testing/suites.spec.ts'
    const widget = 'tools/corpus/viewer/widget.spec.tsx'

    for (const file of [
      unit,
      widget,
      missing,
      'tools/dist/old.test.ts',
      'packages/core/node_modules/dep/file.spec.ts'
    ]) {
      await Bun.write(root + '/' + file, '')
    }

    expect(discoverTests(root)).toEqual([missing, widget, unit])
    expect(() => groupTests(discoverTests(root))).toThrow(missing)
    expect(() => groupTests([unit])('corpus')).toThrow('Empty test suite')
    expect(() =>
      suiteFor('tests/integration/typescript/misplaced.test.tsx')
    ).toThrow('no resource suite')
  })
})

test('runner paths are relative to each test project on both platforms', () => {
  const filesFor = groupTests([
    'packages/editor/engine/typescript/tests/history.test.ts',
    'tools/corpus/viewer/DiffTable.spec.tsx'
  ])

  expect(filesFor('editor', packageRoot('editor-engine'))).toEqual([
    './typescript/tests/history.test.ts'
  ])

  expect(filesFor('corpus', corpusRoot)).toEqual([
    './viewer/DiffTable.spec.tsx'
  ])
})
