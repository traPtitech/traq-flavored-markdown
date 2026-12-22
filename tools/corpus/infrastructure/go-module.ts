import path from 'node:path'

import { runProcess } from '../../workspace/infrastructure/process.ts'
import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { publishedGoModule } from '../../workspace/package-graph.ts'
import { corpusRoot, repositoryRoot } from '../../workspace/paths.ts'

const workerModule =
  'github.com/traPtitech/traq-flavored-markdown/tools/corpus/comparison/go'

/** Only the application adapter depends on the SDK and the selected legacy parser. */
export async function applicationGoModule(
  requirements: Record<string, string> = {},
  workerDirectory = path.join(corpusRoot, 'comparison/go')
) {
  const replacement = (module: string, folder: string) =>
    `replace ${module} => ${JSON.stringify(folder.replaceAll('\\', '/'))}`

  return [
    'module corpuscomparison',
    'go 1.27.0',
    'require (',
    ...Object.entries({
      ...requirements,
      [publishedGoModule.path]: 'v0.0.0',
      [workerModule]: 'v0.0.0'
    }).map(([module, version]) => ` ${module} ${version}`),
    ')',
    replacement(publishedGoModule.path, repositoryRoot),
    replacement(workerModule, workerDirectory),
    ''
  ].join('\n')
}

// Build once so changes to local module replacements cannot alter an in-progress run.
export async function withPlainTextWorker(
  baseline: string | undefined,
  run: (worker?: string) => Promise<void>
) {
  if (!baseline) return run()
  return withTempDirectory('corpus-worker-', async temporary => {
    const worker = path.join(
      temporary,
      process.platform === 'win32' ? 'worker.exe' : 'worker'
    )
    await runProcess(
      'go',
      ['build', '-mod=readonly', '-trimpath', '-o', worker, '.'],
      path.join(baseline, 'plain-text'),
      { env: { ...process.env, GOWORK: 'off' }, timeoutMs: 10 * 60 * 1000 }
    )
    await run(worker)
  })
}
