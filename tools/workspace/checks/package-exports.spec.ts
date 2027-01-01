import { expect, test } from 'bun:test'

import { isolatedImports, validateArchive } from './package-exports.ts'

const types = './dist/index.d.ts'
const entry = { types, import: './dist/index.js' }
const editor = {
  '.': entry,
  './base.css': './dist/base.css',
  './theme.css': './dist/theme.css',
  './style.css': './dist/style.css'
}
const files = new Set([
  'package.json',
  'LICENSE',
  'dist/index.js',
  'dist/index.d.ts',
  'dist/base.css',
  'dist/theme.css',
  'dist/style.css'
])

test('consumers retain their expected entries when a manifest loses an export', () => {
  const name = '@traq-flavored-markdown/plugin-commonmark'
  expect(isolatedImports('plugin-commonmark', name)).toEqual([
    name + '/syntax',
    name + '/nodes',
    name + '/renderer'
  ])

  expect(() =>
    validateArchive(
      'plugin-commonmark',
      {
        './syntax': entry,
        './nodes': entry,
        './highlight': entry
      },
      files
    )
  ).toThrow('missing export ./renderer')

  expect(() =>
    validateArchive(
      'plugin-commonmark',
      {
        './syntax': entry,
        './nodes': entry,
        './renderer': entry
      },
      files
    )
  ).toThrow('missing export ./highlight')
})

test('public declarations, modules and assets must all be present in the archive', () => {
  expect(() => validateArchive('editor-vue', editor, files)).not.toThrow()

  for (const file of files) {
    const incomplete = new Set(files)
    incomplete.delete(file)

    expect(() => validateArchive('editor-vue', editor, incomplete)).toThrow(
      'missing ' + file
    )
  }

  for (const file of [
    'scripts/build.ts',
    'kotlin/build.gradle.kts',
    'dist/parser.wasm'
  ]) {
    expect(() =>
      validateArchive('editor-vue', editor, new Set([...files, file]))
    ).toThrow(file)
  }
})

test('unreviewed subpaths and incomplete module exports fail before installation', () => {
  expect(() =>
    validateArchive('editor-vue', { ...editor, './private': entry }, files)
  ).toThrow('unexpected export ./private')

  for (const invalid of [
    { types },
    { import: entry.import },
    { types, import: './dist/*.js' }
  ]) {
    expect(() =>
      validateArchive('editor-vue', { ...editor, '.': invalid }, files)
    ).toThrow('editor-vue:')
  }
})
