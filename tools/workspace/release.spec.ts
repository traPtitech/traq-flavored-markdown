import path from 'node:path'

import { expect, test } from 'bun:test'

import { packageNames, packageRoot, repositoryRoot } from './paths.ts'
import { type Manifest, parseRelease, validateWorkspace } from './release.ts'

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
    version: '1.2.3',
    tag: 'latest',
    mode: 'dry-run'
  })

  expect(parseRelease(['v1.2.3-rc.1', '--publish'])).toEqual({
    version: '1.2.3-rc.1',
    tag: 'next',
    mode: 'publish'
  })

  for (const label of ['1.2.3', 'core@1.2.3', 'v01.2.3', 'v1.2.3+build.1']) {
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
  expect(() => validateWorkspace(workspace(), '0.1.0')).not.toThrow()
  const versionMismatch = workspace()
  versionMismatch.packages.sdk.version = '0.1.1'

  expect(() => validateWorkspace(versionMismatch, '0.1.0')).toThrow(
    'sdk manifest does not match'
  )

  const peerMismatch = workspace()

  peerMismatch.packages['profile-traq'].peerDependencies![names.sdk] = '0.1.1'

  expect(() => validateWorkspace(peerMismatch, '0.1.0')).toThrow(
    'profile-traq peerDependencies.@traq-flavored-markdown/sdk is 0.1.1, expected 0.1.0'
  )

  expect(() => validateWorkspace(peerMismatch)).not.toThrow()

  const runtimeMismatch = workspace()
  runtimeMismatch.packages['runtime-traq'].dependencies = {
    [names.core]: '0.1.2'
  }

  expect(() => validateWorkspace(runtimeMismatch, '0.1.0')).toThrow(
    'runtime-traq dependencies.@traq-flavored-markdown/core is 0.1.2, expected 0.1.0'
  )

  const extraPeer = workspace()
  extraPeer.packages['plugin-commonmark'].peerDependencies![names.sdk] = '0.1.0'

  expect(() => validateWorkspace(extraPeer, '0.1.0')).toThrow(
    'upward npm dependency sdk'
  )
})

test('repository root keeps package and workspace dependency versions synchronized', async () => {
  const root = (await Bun.file(
    path.join(repositoryRoot, 'package.json')
  ).json()) as Manifest

  const packages = Object.fromEntries(
    await Promise.all(
      packageNames.map(
        async name =>
          [
            name,
            (await Bun.file(
              path.join(packageRoot(name), 'package.json')
            ).json()) as Manifest
          ] as const
      )
    )
  ) as ReturnType<typeof workspace>['packages']

  expect(() =>
    validateWorkspace({ root, packages }, root.version)
  ).not.toThrow()
})
