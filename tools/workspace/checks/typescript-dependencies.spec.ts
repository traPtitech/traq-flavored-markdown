import path from 'node:path'

import { expect, test } from 'bun:test'

import { importSpecifiers } from './import-specifiers.ts'
import {
  checkModuleCycles,
  validateDevelopmentDependency,
  validateTypescriptDependency
} from './typescript-dependencies.ts'

test('public imports require runtime declarations and published package entries', () => {
  const check = (specifier: string, peers: Record<string, string> = {}) =>
    validateTypescriptDependency({
      owner: 'plugin-commonmark',
      root: '/workspace/commonmark',
      file: '/workspace/commonmark/typescript/src/index.ts',
      specifier,
      manifest: {
        name: '@traq-flavored-markdown/plugin-commonmark',
        peerDependencies: peers
      },
      workspaceExports: new Map([
        ['@traq-flavored-markdown/core', ['.', './renderer']]
      ])
    })

  expect(() => check('@traq-flavored-markdown/core')).toThrow('undeclared')

  expect(() =>
    check('@traq-flavored-markdown/core', {
      '@traq-flavored-markdown/core': '0.3.0'
    })
  ).not.toThrow()

  const peers = { '@traq-flavored-markdown/core': '*' }

  expect(() =>
    check('@traq-flavored-markdown/core/renderer', peers)
  ).not.toThrow()

  expect(() =>
    check('@traq-flavored-markdown/core/src/private.js', peers)
  ).toThrow('private package entry')

  expect(() => check('highlight.js/lib/core')).toThrow('undeclared')
  expect(() => check('vue', { vue: '*' })).toThrow('UI dependency')
  expect(() => check('fs/promises', { fs: '*' })).toThrow('host runtime')
  expect(() => check('node:fs')).toThrow('host runtime')
  expect(() => check('../../../sdk/index.js')).toThrow('escapes')
})

test('the engine owns Tiptap and the Vue adapter owns the framework', () => {
  const check = (
    owner: 'editor-engine' | 'editor-traq' | 'editor-vue',
    name: string
  ) =>
    validateTypescriptDependency({
      owner,
      root: '/workspace/editor',
      file: '/workspace/editor/typescript/src/index.ts',
      specifier: name,
      manifest: { name: owner, dependencies: { [name]: '*' } },
      workspaceExports: new Map()
    })

  expect(() => check('editor-vue', 'vue')).not.toThrow()
  expect(() => check('editor-engine', 'vue')).toThrow('UI dependency')
  expect(() => check('editor-traq', 'vue')).toThrow('UI dependency')

  for (const name of ['@tiptap/core', 'prosemirror-view']) {
    expect(() => check('editor-engine', name)).not.toThrow()
    expect(() => check('editor-traq', name)).toThrow(
      'outside the editor engine'
    )
    expect(() => check('editor-vue', name)).toThrow('outside the editor engine')
  }
})

test('only the traQ Node entry can import the filesystem loader', () => {
  const root = path.resolve('runtime-traq')
  const check = (entry: string, specifier: string) =>
    validateTypescriptDependency({
      owner: 'runtime-traq',
      root,
      file: path.join(root, 'typescript', 'src', entry),
      specifier,
      manifest: { name: '@traq-flavored-markdown/traq' },
      workspaceExports: new Map()
    })

  expect(() => check('node.ts', 'node:fs/promises')).not.toThrow()
  expect(() => check('browser.ts', 'node:fs/promises')).toThrow('host runtime')
  expect(() => check('node.ts', 'node:fs')).toThrow('host runtime')
})

test('development dependencies cannot be imported from public sources', () => {
  const site = {
    root: '/workspace/core',
    file: '/workspace/core/typescript/src/index.ts',
    specifier: 'test-library',
    manifest: { name: 'core', devDependencies: { 'test-library': '*' } },
    workspaceExports: new Map()
  }

  expect(() =>
    validateTypescriptDependency({ ...site, owner: 'core' })
  ).toThrow('undeclared public dependency')

  expect(() =>
    validateDevelopmentDependency({
      ...site,
      fixturesRoot: '/workspace/fixtures'
    })
  ).not.toThrow()
})

test('development imports use direct declarations and published entry points', () => {
  const root = path.resolve('packages', 'example')
  const fixturesRoot = path.resolve('tests', 'fixtures')
  const check = (specifier: string) =>
    validateDevelopmentDependency({
      root,
      file: path.join(root, 'demo.ts'),
      specifier,
      manifest: {
        name: 'example',
        devDependencies: { '@markdown/runtime': '*' }
      },
      workspaceExports: new Map([
        ['@markdown/runtime', ['.', './parser.wasm']]
      ]),
      fixturesRoot
    })

  expect(() => check('@markdown/runtime/parser.wasm?url')).not.toThrow()
  expect(() => check('../../tests/fixtures/example.json')).not.toThrow()
  expect(() => check('@markdown/runtime/dist/private.js')).toThrow('private')
  expect(() => check('@markdown/transitive')).toThrow('undeclared')
  expect(() => check('../elsewhere/private.js')).toThrow('escapes')
  expect(() => check('../../tests/support/helper.ts')).toThrow('escapes')
})

test('shared editor fixtures depend only on other fixtures and public exports', () => {
  const root = path.resolve('packages/editor/engine')
  const sharedHelpers = path.join(root, 'typescript/tests/helpers')
  const check = (specifier: string) =>
    validateDevelopmentDependency({
      root,
      file: path.join(sharedHelpers, 'markdown.ts'),
      specifier,
      manifest: { name: 'editor-engine' },
      workspaceExports: new Map(),
      fixturesRoot: path.resolve('tests/fixtures'),
      sharedHelpers
    })

  expect(() => check('./references.js')).not.toThrow()
  expect(() => check('../../src/types.js')).toThrow('escapes')
  expect(() => check('../model/helper.js')).toThrow('escapes')
})

test('shared editor test helpers keep the engine source private', () => {
  const root = path.resolve('packages/editor/vue')
  const check = (specifier: string) =>
    validateDevelopmentDependency({
      root,
      file: path.join(root, 'typescript/tests/component.test.ts'),
      specifier,
      manifest: { name: 'editor-vue' },
      workspaceExports: new Map(),
      fixturesRoot: path.resolve('tests/fixtures'),
      sharedHelpers: path.resolve(
        'packages/editor/engine/typescript/tests/helpers'
      )
    })

  expect(() =>
    check('../../../engine/typescript/tests/helpers/fixture.js')
  ).not.toThrow()
  expect(() => check('../../../engine/typescript/src/index.js')).toThrow(
    'escapes'
  )
})

test('module cycles include type imports and re-exports in the diagnostic', () => {
  const sources = new Map([
    ['index.ts', "export * from './state.js'"],
    ['state.ts', "import type { Line } from './analysis/line.js'"],
    ['analysis/line.ts', "export type { Node } from '../state.js'"]
  ])

  const check = () =>
    checkModuleCycles(
      'editor',
      new Map(
        [...sources].map(([file, source]) => [
          file,
          importSpecifiers(file, source)
        ])
      )
    )

  expect(check).toThrow(
    'editor/state.ts -> editor/analysis/line.ts -> editor/state.ts'
  )

  sources.set('analysis/line.ts', "export type { Node } from '@example/core'")
  expect(check).not.toThrow()
})

test('local module resolution includes Vue scripts and directory imports', () => {
  const modules = new Map([
    [
      'view.vue',
      importSpecifiers(
        'view.vue',
        '<script setup lang="ts">import { commands } from "./commands"</script>'
      )
    ],
    ['commands/index.ts', ['../view.vue']]
  ])

  expect(() => checkModuleCycles('ui', modules)).toThrow(
    'ui/view.vue -> ui/commands/index.ts -> ui/view.vue'
  )
})

test('TSX imports and asset queries participate in module cycle checks', () => {
  const widget = importSpecifiers(
    'view.tsx',
    'const el = <p>view</p>; import "./state.js"'
  )
  const modules = new Map([
    ['view.tsx', widget],
    ['state.ts', ['./view.jsx?component']]
  ])

  expect(() => checkModuleCycles('ui', modules)).toThrow(
    'ui/view.tsx -> ui/state.ts -> ui/view.tsx'
  )
})
