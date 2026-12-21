import path from 'node:path'

import {
  jsonArray,
  jsonObject,
  jsonString,
  optionalField,
  parseJson
} from './infrastructure/json.ts'
import { captureProcess } from './infrastructure/process.ts'
import {
  type GoModule,
  goModules,
  publishedGoModule,
  readGoWorkspace
} from './package-graph.ts'
import { repositoryRoot } from './paths.ts'
import { goVersion } from './release/version.ts'

type GoWork = {
  Use: { DiskPath: string }[] | null
  Replace:
    | {
        Old: { Path: string; Version?: string }
        New: { Path: string; Version?: string }
      }[]
    | null
}

export function validateGoMod(module: GoModule, version: string) {
  if (module.manifest.Replace?.length) {
    throw new Error(
      `${module.directory}: module-local replacements prevent distribution`
    )
  }

  if (
    module.directory !== '.' &&
    module.manifest.Require?.find(item => item.Path === publishedGoModule.path)
      ?.Version !== version
  ) {
    throw new Error(
      `${module.directory}: Go dependencies do not match ${version}`
    )
  }
}

export function validateGoWork(workspace: GoWork, version: string) {
  const used = (workspace.Use ?? []).map(item => item.DiskPath)
  if (
    used.length !== goModules.length ||
    goModules.some(
      module =>
        !used.includes(module.directory === '.' ? '.' : './' + module.directory)
    )
  ) {
    throw new Error('go.work must use all local modules')
  }

  const replacements = workspace.Replace ?? []
  if (
    replacements.length !== 1 ||
    replacements[0].Old.Path !== publishedGoModule.path ||
    replacements[0].Old.Version !== version ||
    replacements[0].New.Path !== '.' ||
    replacements[0].New.Version
  ) {
    throw new Error(`go.work replacements do not match ${version}`)
  }
}

async function go(cwd: string, args: string[], workspaceOff = false) {
  return captureProcess('go', args, cwd, {
    env: { ...Bun.env, ...(workspaceOff ? { GOWORK: 'off' } : {}) }
  })
}

async function readWork(root: string): Promise<GoWork> {
  const location = 'go work edit -json'
  const work = jsonObject(
    parseJson(await go(root, ['work', 'edit', '-json']), location),
    location
  )
  const endpoint = (value: unknown, field: string) => {
    const info = jsonObject(value, field)
    const version = optionalField(info.Version, field + '.Version', jsonString)
    return {
      Path: jsonString(info.Path, field + '.Path'),
      ...(version === undefined ? {} : { Version: version })
    }
  }

  return {
    Use:
      work.Use === null || work.Use === undefined
        ? null
        : jsonArray(work.Use, 'go.work Use').map(value => ({
            DiskPath: jsonString(
              jsonObject(value, 'go.work use').DiskPath,
              'go.work use DiskPath'
            )
          })),
    Replace:
      work.Replace === null || work.Replace === undefined
        ? null
        : jsonArray(work.Replace, 'go.work Replace').map(value => {
            const replacement = jsonObject(value, 'go.work replacement')
            return {
              Old: endpoint(replacement.Old, 'go.work replacement Old'),
              New: endpoint(replacement.New, 'go.work replacement New')
            }
          })
  }
}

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

  goVersion(version)

  let modules = await readGoWorkspace(root)
  const { path: published } = publishedGoModule

  if (mode === '--prepare') {
    for (const module of modules) {
      if (module.directory === '.') continue

      await go(
        path.join(root, module.directory),
        ['mod', 'edit', `-require=${published}@${version}`],
        true
      )

      const sum = Bun.file(path.join(root, module.directory, 'go.sum'))
      if (await sum.exists()) {
        const original = await sum.text()
        const retained = original
          .split('\n')
          .filter(line => !line.startsWith(published + ' '))
          .join('\n')
        if (original !== retained) await Bun.write(sum, retained)
      }
    }

    const workspace = await readWork(root)
    const edits = (workspace.Replace ?? [])
      .filter(item => item.Old.Path === published)
      .map(
        item =>
          `-dropreplace=${published}${item.Old.Version ? '@' + item.Old.Version : ''}`
      )
    await go(root, [
      'work',
      'edit',
      ...edits,
      `-replace=${published}@${version}=.`
    ])
    modules = await readGoWorkspace(root)
  }

  for (const module of modules) validateGoMod(module, version)
  validateGoWork(await readWork(root), version)
  console.log(`Go module dependencies and workspace match ${version}`)
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) {
  await runGoRelease(Bun.argv.slice(2))
}
