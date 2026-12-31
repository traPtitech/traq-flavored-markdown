import { expect, test } from 'bun:test'

import { parseRelease } from './release.ts'
import { publishArguments } from './release/services.ts'
import { goVersion } from './release/version.ts'
import {
  type Manifest,
  readWorkspace,
  validateWorkspace
} from './release/workspace.ts'

const names = {
  core: '@traq-flavored-markdown/core',
  commonmark: '@traq-flavored-markdown/plugin-commonmark',
  extensions: '@traq-flavored-markdown/plugin-extensions',
  traq: '@traq-flavored-markdown/plugin-traq',
  sdk: '@traq-flavored-markdown/sdk',
  editorCore: '@traq-flavored-markdown/editor-core',
  profile: '@traq-flavored-markdown/profile-traq',
  editor: '@traq-flavored-markdown/editor'
}

const manifest = (
  name: string,
  peerDependencies?: Record<string, string>
): Manifest => ({
  name,
  version: '0.1.0',
  publishConfig: { access: 'public', registry: 'https://registry.npmjs.org' },
  ...(peerDependencies && { peerDependencies })
})

const workspace = () => ({
  root: { name: 'traq-flavored-markdown', version: '0.1.0', private: true },
  packages: {
    core: manifest(names.core),
    'plugin-commonmark': manifest(names.commonmark, { [names.core]: '0.1.0' }),
    'plugin-extensions': manifest(names.extensions, { [names.core]: '0.1.0' }),
    'plugin-traq': manifest(names.traq, {
      [names.core]: '0.1.0'
    }),
    'profile-traq': manifest(names.profile, {
      [names.sdk]: '0.1.0'
    }),
    'runtime-traq': manifest('@traq-flavored-markdown/traq', {
      [names.sdk]: '0.1.0'
    }),
    'editor-core': manifest(names.editorCore, {
      [names.core]: '0.1.0'
    }),
    'editor-traq': manifest('@traq-flavored-markdown/editor-traq', {
      [names.core]: '0.1.0',
      [names.editorCore]: '0.1.0',
      [names.profile]: '0.1.0'
    }),
    'editor-engine': manifest(names.editor, {
      [names.editorCore]: '0.1.0'
    }),
    'editor-vue': manifest('@traq-flavored-markdown/editor-vue', {
      [names.editorCore]: '0.1.0',
      [names.editor]: '0.1.0'
    }),
    sdk: manifest(names.sdk, {
      [names.core]: '0.1.0'
    })
  }
})

test('release labels are strict and choose the dist-tag', () => {
  expect(parseRelease(['v1.2.3'])).toEqual({
    version: goVersion('v1.2.3'),
    mode: 'dry-run'
  })

  expect(parseRelease(['v1.2.3-rc.1', '--publish'])).toEqual({
    version: goVersion('v1.2.3-rc.1'),
    mode: 'publish'
  })

  for (const label of [
    'v2.0.0',
    '1.2.3',
    'core@1.2.3',
    'v01.2.3',
    'v1.2.3+build.1'
  ]) {
    expect(() => parseRelease([label])).toThrow('usage:')
  }

  expect(() => parseRelease(['vv1.2.3'])).toThrow('usage:')
  expect(() => parseRelease([])).toThrow('usage:')
  expect(() => parseRelease(['v1.2.3', '--unknown'])).toThrow('usage:')

  expect(() => parseRelease(['v1.2.3', '--check', '--publish'])).toThrow(
    'usage:'
  )
})

test('workspace validation identifies mismatched versions and dependency sections', () => {
  expect(() =>
    validateWorkspace(workspace(), goVersion('v0.1.0'))
  ).not.toThrow()

  const versionMismatch = workspace()
  versionMismatch.packages.sdk.version = '0.1.1'

  expect(() => validateWorkspace(versionMismatch, goVersion('v0.1.0'))).toThrow(
    'sdk manifest does not match'
  )

  const peerMismatch = workspace()

  peerMismatch.packages['profile-traq'].peerDependencies![names.sdk] = '0.1.1'

  expect(() => validateWorkspace(peerMismatch, goVersion('v0.1.0'))).toThrow(
    'profile-traq peerDependencies.@traq-flavored-markdown/sdk is 0.1.1, expected 0.1.0'
  )

  expect(() => validateWorkspace(peerMismatch)).not.toThrow()

  const runtimeMismatch = workspace()
  runtimeMismatch.packages['runtime-traq'].dependencies = {
    [names.core]: '0.1.2'
  }

  expect(() => validateWorkspace(runtimeMismatch, goVersion('v0.1.0'))).toThrow(
    'runtime-traq dependencies.@traq-flavored-markdown/core is 0.1.2, expected 0.1.0'
  )

  const extraPeer = workspace()
  extraPeer.packages['plugin-commonmark'].peerDependencies![names.sdk] = '0.1.0'

  expect(() => validateWorkspace(extraPeer, goVersion('v0.1.0'))).toThrow(
    'disallowed owner dependency sdk'
  )
})

test('repository root keeps package and workspace dependency versions synchronized', async () => {
  const current = await readWorkspace()

  expect(() =>
    validateWorkspace(current, goVersion('v' + current.root.version))
  ).not.toThrow()
})

test('dry runs and publication share explicit npm scopes and dist tags', () => {
  const version = goVersion('v0.8.0-rc.1')
  const names = ['core', 'sdk']
  const args = publishArguments(names, version, 'publish')

  expect(args).toEqual([
    'publish',
    '--workspace=core',
    '--workspace=sdk',
    '--ignore-scripts',
    '--access',
    'public',
    '--registry=https://registry.npmjs.org',
    '--tag',
    'next'
  ])

  expect(publishArguments(names, version, 'dry-run')).toEqual([
    ...args,
    '--dry-run'
  ])

  expect(() => publishArguments([], version, 'publish')).toThrow(
    'at least one npm package'
  )
})
