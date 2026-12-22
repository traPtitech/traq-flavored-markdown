import path from 'node:path'

import { jsonObject } from '../infrastructure/json.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'

const optionalEntries = new Set([
  '@traq-flavored-markdown/plugin-commonmark/highlight',
  '@traq-flavored-markdown/plugin-extensions/math'
])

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

/** Each consumer declares one public package; npm resolves its actual peer graph. */
export async function checkIsolatedPackages(
  packages: {
    name: string
    root: string
  }[],
  overrides: Record<string, string>
) {
  const check = async (item: (typeof packages)[number]) => {
    await withTempDirectory('markdown-isolated-', async directory => {
      await installPacked(
        directory,
        { [item.name]: overrides[item.name] },
        overrides
      )

      const manifest = await readPackageManifest(
        path.join(item.root, 'package.json')
      )

      const entries = Object.entries(
        jsonObject(manifest.exports, item.name + '.exports')
      )
        .filter(
          ([, value]) =>
            value &&
            typeof value === 'object' &&
            ('import' in value || 'default' in value)
        )
        .map(([entry]) => item.name + (entry === '.' ? '' : entry.slice(1)))
        .filter(entry => !optionalEntries.has(entry))

      await Bun.write(
        path.join(directory, 'consumer.mjs'),
        entries
          .map(entry => `await import(${JSON.stringify(entry)})`)
          .join('\n')
      )

      await captureProcess('node', ['consumer.mjs'], directory)

      console.log(
        `[check:package] Isolated ${item.name}: ${entries.length} entries passed`
      )
    })
  }

  const pending = packages.toReversed()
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
