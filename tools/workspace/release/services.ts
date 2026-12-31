import { readNpmPack } from '../infrastructure/npm-pack.ts'
import { captureProcess, runProcess } from '../infrastructure/process.ts'
import { repositoryRoot } from '../paths.ts'
import type { ReleasePorts } from './publication.ts'
import type { Version } from './version.ts'
import { readWorkspace, registry, validateWorkspace } from './workspace.ts'

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

const run = (args: string[]) =>
  runProcess(args[0], args.slice(1), repositoryRoot)

const capture = async (args: string[]) =>
  (await captureProcess(args[0], args.slice(1), repositoryRoot)).trim()

export function publishArguments(
  names: readonly string[],
  version: Version,
  mode: 'dry-run' | 'publish'
) {
  if (names.length === 0) throw new Error('Expected at least one npm package')

  return [
    'publish',
    ...names.map(name => '--workspace=' + name),
    '--ignore-scripts',
    '--access',
    'public',
    '--registry=' + registry,
    '--tag',
    version.distTag,
    ...(mode === 'dry-run' ? ['--dry-run'] : [])
  ]
}

export function dryRun(names: string[], version: Version) {
  return run([npm, ...publishArguments(names, version, 'dry-run')])
}

export async function prepareNpm(
  version: Version,
  { graph, packages }: ReturnType<typeof validateWorkspace>
) {
  const workspaces = packages.map(item => '--workspace=' + item.name)

  await run([
    npm,
    'version',
    version.npm,
    ...workspaces,
    '--include-workspace-root',
    '--workspaces-update=false',
    '--git-tag-version=false',
    '--ignore-scripts',
    '--allow-same-version'
  ])

  for (const { owner, name: packageName } of packages) {
    const fields = graph
      .workspaceDependencies(owner)
      .map(({ section, name }) => `${section}.${name}=${version.npm}`)

    if (fields.length) {
      await run([npm, 'pkg', 'set', ...fields, `--workspace=${packageName}`])
    }
  }

  validateWorkspace(await readWorkspace(), version)
  await run([Bun.argv[0], 'install', '--lockfile-only', '--ignore-scripts'])
}

export const currentRevision = () => capture(['git', 'rev-parse', 'HEAD'])

export const releasePorts: ReleasePorts = {
  async publishedIntegrity(name, version) {
    const response = await fetch(
      `${registry}/${encodeURIComponent(name)}/${version}`
    )
    if (response.status === 404) return undefined

    if (!response.ok) {
      throw new Error(
        `Cannot inspect ${name}@${version}: HTTP ${response.status}`
      )
    }

    const metadata = (await response.json()) as {
      dist?: { integrity?: unknown }
    }
    const integrity = metadata.dist?.integrity
    if (typeof integrity !== 'string' || !integrity) {
      throw new Error('Missing registry integrity: ' + name)
    }

    return integrity
  },

  async archiveIntegrity(name) {
    const json = await capture([
      npm,
      'pack',
      '--workspace=' + name,
      '--json',
      '--ignore-scripts',
      '--dry-run'
    ])

    return readNpmPack(json, name).integrity
  },

  async tagRevision(tag) {
    const refs = (
      await capture([
        'git',
        'ls-remote',
        '--tags',
        'origin',
        `refs/tags/${tag}`,
        `refs/tags/${tag}^{}`
      ])
    )
      .split('\n')
      .filter(Boolean)
      .map(line => line.split(/\s+/))

    return refs.find(([, name]) => name.endsWith('^{}'))?.[0] ?? refs[0]?.[0]
  },

  publishPackage: (name, version) =>
    run([npm, ...publishArguments([name], version, 'publish')]),

  async publishTag(tag, revision) {
    const existing = await capture(['git', 'tag', '--list', tag])

    if (existing) {
      const local = await capture(['git', 'rev-parse', `refs/tags/${tag}^{}`])
      if (local !== revision) {
        throw new Error(
          `Local tag ${tag} points to ${local}, expected ${revision}`
        )
      }
    } else {
      await run(['git', 'tag', '-a', tag, revision, '-m', tag])
    }

    await run(['git', 'push', 'origin', `refs/tags/${tag}`])
  }
}
