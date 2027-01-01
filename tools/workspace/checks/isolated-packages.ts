import { deepStrictEqual } from 'node:assert'
import path from 'node:path'

import { type NpmOwner } from '../descriptor.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import type { NpmWorkspace } from '../package-graph.ts'
import { repositoryRoot } from '../paths.ts'
import { isolatedImports } from './package-exports.ts'

export async function installPacked(
  directory: string,
  dependencies: Record<string, string>,
  overrides: Record<string, string>
) {
  await Bun.write(
    path.join(directory, 'package.json'),
    JSON.stringify({ private: true, type: 'module', dependencies, overrides })
  )

  await captureProcess(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-save',
      '--no-audit',
      '--no-fund',
      '--registry=https://registry.npmjs.org'
    ],
    directory
  )
}

async function checkInstalledDependencies(
  directory: string,
  owner: NpmOwner,
  { graph, manifests }: NpmWorkspace
) {
  const excluded = graph.order
    .filter(other => !graph.allows(owner, other))
    .map(other => manifests[other].name)

  if (!graph.allows(owner, 'editor-vue')) excluded.push('vue')
  if (!graph.allows(owner, 'editor-engine')) {
    excluded.push('@tiptap/core', '@tiptap/pm', 'prosemirror-view')
  }

  for (const name of excluded) {
    const file = path.join(directory, 'node_modules', name, 'package.json')
    if (await Bun.file(file).exists()) {
      throw new Error(`${owner}: unexpected installed dependency ${name}`)
    }
  }
}

async function checkPortableConsumer(
  directory: string,
  owner: 'runtime-traq' | 'editor-traq',
  compiler: string
) {
  const consumer = owner + '.ts'

  await Bun.write(
    path.join(directory, consumer),
    Bun.file(path.join(repositoryRoot, 'tests/package-consumer', consumer))
  )

  const files = await captureProcess(
    Bun.argv[0],
    [
      compiler,
      '--noEmit',
      '--listFiles',
      '--strict',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--lib',
      owner === 'runtime-traq' ? 'ESNext,WebWorker' : 'ESNext',
      consumer
    ],
    directory
  )

  if (owner === 'runtime-traq') {
    const declarations = files.replaceAll('\\', '/').split(/\r?\n/)
    const spi = declarations.find(file =>
      /\/@traq-flavored-markdown\/[^/]+\/dist\/spi\.d\.ts$/.test(file)
    )

    if (spi) {
      throw new Error(
        'The application entry point loads a runtime SPI declaration: ' + spi
      )
    }
  }

  await captureProcess('node', [consumer], directory)
}

/** Each consumer declares one public package; npm resolves its actual peer graph. */
export async function checkIsolatedPackages(
  workspace: NpmWorkspace,
  overrides: Record<string, string>,
  compiler: string
) {
  const check = async (owner: NpmOwner) => {
    const manifest = workspace.manifests[owner]

    await withTempDirectory('markdown-isolated-', async directory => {
      await installPacked(
        directory,
        { [manifest.name]: overrides[manifest.name] },
        overrides
      )

      await checkInstalledDependencies(directory, owner, workspace)

      if (owner === 'runtime-traq' || owner === 'editor-traq') {
        await checkPortableConsumer(directory, owner, compiler)
      }

      const installed = await readPackageManifest(
        path.join(directory, 'node_modules', manifest.name, 'package.json')
      )

      deepStrictEqual(installed.name, manifest.name)
      deepStrictEqual(installed.version, manifest.version)
      deepStrictEqual(
        installed.exports,
        manifest.exports,
        owner + ': installed exports differ'
      )

      const entries = isolatedImports(owner, manifest.name)

      await Bun.write(
        path.join(directory, 'consumer.mjs'),
        entries
          .map(entry => `await import(${JSON.stringify(entry)})`)
          .join('\n')
      )

      await captureProcess('node', ['consumer.mjs'], directory)

      console.log(
        `[check:package] Isolated ${manifest.name}: ${entries.length} entries passed`
      )
    })
  }

  const pending = workspace.graph.order.toReversed()
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(pending.length, 3) }, async () => {
      for (let item = pending.pop(); item; item = pending.pop()) {
        await check(item)
      }
    })
  )

  const failures = results.flatMap(result =>
    result.status === 'rejected' ? [result.reason] : []
  )

  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) {
    throw new AggregateError(failures, 'Isolated package checks failed')
  }
}
