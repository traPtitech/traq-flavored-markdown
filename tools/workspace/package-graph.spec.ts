import path from 'node:path'

import { expect, test } from 'bun:test'

import { withTempDirectory } from './infrastructure/temp-directory.ts'
import {
  dependencyGraph,
  npmPackageGraph,
  readGoWorkspace,
  readNpmPackageGraph,
  validateGoOwnership
} from './package-graph.ts'

const repository = 'github.com/traPtitech/traq-flavored-markdown'
const modulePath = (directory: string) => `${repository}/${directory}`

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
  const go = await readGoWorkspace()
  expect(go.map(module => module.directory)).toEqual([
    '.',
    'examples/traq/go',
    'tests/integration/go'
  ])
  await validateGoOwnership()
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

    expect(() => npmPackageGraph(changed)).toThrow('upward npm dependency')
  }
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

  expect(() => npmPackageGraph(upward)).toThrow('upward npm dependency')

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

test('Go package ownership follows imports inside the shared module', async () => {
  await withTempDirectory('go-package-graph-', async root => {
    await Bun.write(
      path.join(root, 'go.mod'),
      `module ${repository}\n\ngo 1.26.0\n`
    )
    const source = (pkg: string, dependency?: string) =>
      Bun.write(
        path.join(root, pkg, 'example.go'),
        `package example\n${dependency ? `import _ "${modulePath(dependency)}"\n` : ''}`
      )

    const core = 'packages/core/go/ast'
    const sdk = 'packages/sdk/go'
    const plugin = 'packages/plugins/commonmark/go'
    await source('.', sdk)
    await source(core)
    await source(sdk, core)
    await source(plugin, core)
    await validateGoOwnership(root)

    await source(sdk, plugin)
    await expect(validateGoOwnership(root)).rejects.toThrow(
      'upward Go dependency'
    )

    await source(sdk)
    await source(core, sdk)
    await expect(validateGoOwnership(root)).rejects.toThrow(
      'upward Go dependency'
    )
  })
}, 30000)
