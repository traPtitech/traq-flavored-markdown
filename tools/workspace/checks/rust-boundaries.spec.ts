import path from 'node:path'

import { expect, test } from 'bun:test'

import { parseCargoWorkspace } from '../infrastructure/cargo-metadata.ts'
import { repositoryRoot } from '../paths.ts'
import { productionCrates, validateCargoTree } from './rust-boundaries.ts'

test('production crates require both a workspace owner and a capability policy', () => {
  const crate = (name: string, directory: string) => ({
    name,
    manifestPath: path.join(repositoryRoot, directory, 'Cargo.toml'),
    dependencies: []
  })

  const ast = crate('markdown-ast', 'packages/core/rust/ast')

  expect(
    productionCrates([ast, crate('example', 'examples/traq/rust')])
  ).toEqual([{ name: ast.name, owner: 'core', dependencies: [] }])

  expect(() =>
    productionCrates([crate('other', 'packages/core-extra')])
  ).toThrow('unknown crate owner')

  expect(() =>
    productionCrates([crate('other', 'packages/core/rust/other')])
  ).toThrow('missing capability policy')
})

test('incomplete metadata cannot silently drop a workspace member', () => {
  expect(() =>
    parseCargoWorkspace({ workspace_members: ['missing'], packages: [] })
  ).toThrow('Missing Cargo workspace members: missing')
})

test('the resolved native traQ tree rejects transitive wire dependencies', () => {
  const root = 'traq-markdown'
  const tree = 'traq-markdown v1.0.0\r\ntraq-markdown-grammar v1.0.0\r\n'
  expect(() => validateCargoTree(root, tree)).not.toThrow()
  expect(() => validateCargoTree(root, '')).toThrow(
    'unexpected cargo tree root'
  )

  expect(() =>
    validateCargoTree(root, tree + 'markdown-runtime-wire v1.0.0 (*)')
  ).toThrow(
    'traq-markdown: disallowed capability dependency markdown-runtime-wire'
  )
})
