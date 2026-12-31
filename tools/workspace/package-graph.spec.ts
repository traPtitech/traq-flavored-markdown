import { expect, test } from 'bun:test'

import { dependencyGraph } from './dependency-graph.ts'
import { owners, pluginOwners, workspaceOwners } from './descriptor.ts'
import { npmPackageGraph, readNpmPackageGraph } from './package-graph.ts'

test('workspace ownership and plugin groups resolve unambiguously', () => {
  const directories = new Set<string>()

  for (const owner of workspaceOwners) {
    const { directory, allows } = owners[owner]
    expect(directories.has(directory)).toBe(false)
    directories.add(directory)

    for (const dependency of allows) {
      expect(Object.hasOwn(owners, dependency)).toBe(true)
    }
  }

  const groups = pluginOwners.map(owner => owners[owner].nodeGroup)
  expect(new Set(groups).size).toBe(groups.length)
})

test('dependency order and ownership follow the manifest graph', async () => {
  const { graph } = await readNpmPackageGraph()

  expect(graph.order).toEqual([
    'core',
    'plugin-commonmark',
    'plugin-extensions',
    'plugin-traq',
    'sdk',
    'editor-core',
    'profile-traq',
    'runtime-traq',
    'editor-engine',
    'editor-traq',
    'editor-vue'
  ])

  expect(graph.allows('sdk', 'core')).toBe(true)
  expect(graph.allows('core', 'sdk')).toBe(false)
  expect(graph.dependencies.get('editor-core')).toEqual(new Set(['core']))
  expect(graph.dependencies.get('editor-traq')).toEqual(
    new Set(['core', 'editor-core', 'profile-traq'])
  )
  expect(graph.dependencies.get('editor-engine')).toEqual(
    new Set(['editor-core'])
  )
  expect(graph.dependencies.get('editor-vue')).toEqual(
    new Set(['editor-core', 'editor-engine'])
  )
  expect(graph.allows('editor-vue', 'core')).toBe(true)
  expect(graph.allows('editor-vue', 'profile-traq')).toBe(false)
  expect(graph.allows('profile-traq', 'editor-core')).toBe(false)
  expect(graph.allows('profile-traq', 'editor-engine')).toBe(false)
  expect(graph.allows('runtime-traq', 'editor-core')).toBe(false)
  expect(graph.allows('editor-traq', 'editor-engine')).toBe(false)
  expect(graph.allows('editor-traq', 'runtime-traq')).toBe(false)
  expect(graph.allows('editor-engine', 'sdk')).toBe(false)
})

test('an internal owner cannot replace a public npm name', async () => {
  const { manifests } = await readNpmPackageGraph()
  manifests['editor-engine'].name = '@traq-flavored-markdown/editor-engine'

  expect(() => npmPackageGraph(manifests)).toThrow(
    'editor-engine: expected npm package @traq-flavored-markdown/editor, got @traq-flavored-markdown/editor-engine'
  )
})

test('only the traQ editor adapter connects editing and profile policy', async () => {
  const { manifests } = await readNpmPackageGraph()

  for (const [owner, dependency] of [
    ['editor-core', 'sdk'],
    ['editor-engine', 'profile-traq'],
    ['editor-vue', 'editor-traq'],
    ['editor-traq', 'editor-engine'],
    ['editor-traq', 'runtime-traq'],
    ['profile-traq', 'editor-core'],
    ['runtime-traq', 'editor-core']
  ] as const) {
    const changed = structuredClone(manifests)
    changed[owner].peerDependencies = {
      ...changed[owner].peerDependencies,
      [changed[dependency].name]: '0.1.7'
    }

    expect(() => npmPackageGraph(changed)).toThrow(
      'disallowed owner dependency'
    )
  }
})

test('the portable SDK has no runtime dependencies', async () => {
  const { manifests } = await readNpmPackageGraph()
  manifests.sdk.dependencies = { external: '*' }

  expect(() => npmPackageGraph(manifests)).toThrow('sdk: runtime dependencies')
})

test('workspace graph catches cycles and runtime coupling', async () => {
  const { manifests } = await readNpmPackageGraph()
  const copy = () => structuredClone(manifests)
  const runtime = copy()

  runtime['plugin-commonmark'].dependencies = {
    '@traq-flavored-markdown/core': '0.1.7'
  }

  expect(() => npmPackageGraph(runtime)).toThrow('must be peer dependencies')

  runtime['plugin-commonmark'].dependencies = {
    '@traq-flavored-markdown/missing': '0.1.7'
  }

  expect(() => npmPackageGraph(runtime)).toThrow(
    'unknown workspace dependency in dependencies: @traq-flavored-markdown/missing'
  )

  const cycle = copy()
  cycle.core.peerDependencies = { '@traq-flavored-markdown/sdk': '0.1.7' }
  expect(() => npmPackageGraph(cycle)).toThrow('Circular package dependency')
  const upward = copy()
  delete upward['plugin-commonmark'].peerDependencies

  upward.core.peerDependencies = {
    '@traq-flavored-markdown/plugin-commonmark': '0.1.7'
  }

  expect(() => npmPackageGraph(upward)).toThrow('disallowed owner dependency')

  expect(() =>
    dependencyGraph<string>([
      ['a', ['missing']],
      ['b', []]
    ])
  ).toThrow('Unknown package dependency')

  expect(() =>
    dependencyGraph<string>([
      ['a', ['b']],
      ['b', ['a']]
    ])
  ).toThrow('Circular package dependency')
})
