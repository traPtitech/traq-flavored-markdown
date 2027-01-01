import { repositoryRoot } from './paths.ts'
import { checkGoRelease, planGoPreparation } from './release/go.ts'
import { goVersion } from './release/version.ts'

export async function runGoRelease(args: string[], root = repositoryRoot) {
  const [version, mode, ...rest] = args
  if (
    !version ||
    !['--prepare', '--check'].includes(mode ?? '') ||
    rest.length
  ) {
    throw new Error(
      'usage: bun tools/workspace/release-go.ts v<0-or-1>.<minor>.<patch> [--prepare|--check]'
    )
  }

  const release = goVersion(version)

  if (mode === '--prepare') {
    const prepare = await planGoPreparation(release, root)
    await prepare()
  } else {
    await checkGoRelease(release, root)
  }
}

if (import.meta.main) await runGoRelease(Bun.argv.slice(2))
