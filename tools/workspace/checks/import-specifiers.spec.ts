import path from 'node:path'

import { expect, test } from 'bun:test'

import { importSpecifiers } from './import-specifiers.ts'
import {
  checkModuleCycles,
  validateDevelopmentDependency,
  validateTypescriptDependency
} from './typescript-dependencies.ts'

test('public imports must satisfy both ownership and direct runtime declarations', () => {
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
      owners: new Map([
        ['@traq-flavored-markdown/core', 'core'],
        ['@traq-flavored-markdown/sdk', 'sdk']
      ])
    })

  expect(() => check('@traq-flavored-markdown/core')).toThrow('undeclared')

  expect(() =>
    check('@traq-flavored-markdown/core', {
      '@traq-flavored-markdown/core': '0.3.0'
    })
  ).not.toThrow()

  expect(() =>
    check('@traq-flavored-markdown/sdk', {
      '@traq-flavored-markdown/sdk': '0.3.0'
    })
  ).toThrow('upward')

  expect(() => check('highlight.js/lib/core')).toThrow('undeclared')
  expect(() => check('vue', { vue: '*' })).toThrow('UI dependency')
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
      owners: new Map()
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
      owners: new Map()
    })

  expect(() => check('node.ts', 'node:fs/promises')).not.toThrow()
  expect(() => check('browser.ts', 'node:fs/promises')).toThrow('host runtime')
  expect(() => check('node.ts', 'node:fs')).toThrow('host runtime')
})

test('keeps authored imports, re-exports and literal module loads', () => {
  expect(
    importSpecifiers(
      'module.ts',
      `import type { Node } from 'types'
       import 'side-effect'
       export { value } from 'exports'
       const lazy = import('lazy')
       const legacy = require('legacy')
       const asset = import.meta.resolve('package/asset.wasm')
       type Inline = import('inline-types').Node
       import Equals = require('equals')
       const computed = import(name)
       const text = "import 'not-a-module'"
       // import 'comment-only'
      `
    )
  ).toEqual([
    'types',
    'side-effect',
    'exports',
    'lazy',
    'legacy',
    'package/asset.wasm',
    'inline-types',
    'equals'
  ])
})

test.each(['</script>', '</script >', '</script\t>', '</script\n>'])(
  'reads dependencies before the Vue closing tag %s',
  closing => {
    expect(
      importSpecifiers(
        'input.vue',
        `<script setup lang="ts">import value from '/@/store'${closing}`
      )
    ).toEqual(['/@/store'])
  }
)

test('reads ordinary and setup scripts independently, including quoted tag delimiters', () => {
  expect(
    importSpecifiers(
      'input.vue',
      `<script lang="ts" data-example=">">
         export { value } from 'ordinary'
       </script>
       <script setup lang="ts">
         import type { Node } from 'setup-types'
         const lazy = import('setup-lazy')
       </script>`
    )
  ).toEqual(['ordinary', 'setup-types', 'setup-lazy'])
})

test('ignores fake scripts in comments and dependencies in non-script blocks', () => {
  expect(
    importSpecifiers(
      'input.vue',
      `<!-- <script src="comment-only">import 'comment-only'</script> -->
       <template><p>import 'template-only'</p></template>
       <docs>import 'docs-only'</docs>
       <style>.example { content: "import 'style-only'"; }</style>
       <script setup>import 'actual'</script>`
    )
  ).toEqual(['actual'])
})

test.each(['./external.ts', '/@/store', '../../outside.ts'])(
  'includes external script %s in the ownership check',
  src => {
    expect(importSpecifiers('input.vue', `<script src="${src}" />`)).toEqual([
      src
    ])
  }
)

test('reads imports after JSX in a TSX script', () => {
  expect(
    importSpecifiers(
      'input.vue',
      `<script setup lang="tsx">
         const element = <span>Example</span>
         import value from 'after-jsx'
       </script>`
    )
  ).toEqual(['after-jsx'])
})

test('allows components with only a template', () => {
  expect(
    importSpecifiers('input.vue', '<template><p>Example</p></template>')
  ).toEqual([])
})

test.each([
  '<script setup>import value from "unfinished"',
  '<script>import "first"</script><script>import "second"</script>',
  '<script setup src="./external.ts" />',
  '<SCRIPT>import "invalid-uppercase-block"</SCRIPT>'
])(
  'rejects malformed SFCs instead of silently skipping dependencies: %s',
  source => {
    expect(() => importSpecifiers('invalid.vue', source)).toThrow(
      'invalid.vue: invalid Vue SFC:'
    )
  }
)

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
