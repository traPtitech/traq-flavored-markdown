import path from 'node:path'

import {
  jsonArray,
  jsonObject,
  jsonString,
  optionalField,
  parseJson
} from '../../infrastructure/json.ts'
import {
  type GoModule,
  goModules,
  publishedGoModule,
  readGoWorkspace
} from '../go-workspace.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { repositoryRoot } from '../paths.ts'
import type { Version } from './version.ts'

type GoWork = {
  Use: { DiskPath: string }[] | null
  Replace:
    | {
        Old: { Path: string; Version?: string }
        New: { Path: string; Version?: string }
      }[]
    | null
}

function checkDistributable(module: GoModule) {
  if (module.manifest.Replace?.length) {
    throw new Error(
      `${module.directory}: module-local replacements prevent distribution`
    )
  }
}

export function validateGoMod(module: GoModule, version: string) {
  checkDistributable(module)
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

function validateWorkspaceShape(workspace: GoWork) {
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

  for (const replacement of workspace.Replace ?? []) {
    if (replacement.Old.Path !== publishedGoModule.path) {
      throw new Error(
        'Unexpected go.work replacement for ' + replacement.Old.Path
      )
    }
  }
}

export function validateGoWork(workspace: GoWork, version: string) {
  validateWorkspaceShape(workspace)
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

function editWork(root: string, args: string[]) {
  return captureProcess('go', ['work', 'edit', ...args], root, {
    env: { ...Bun.env, GOWORK: path.resolve(root, 'go.work') }
  })
}

async function readWork(root: string): Promise<GoWork> {
  const location = 'go work edit -json'
  const work = jsonObject(
    parseJson(await editWork(root, ['-json']), location),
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

export async function checkGoRelease({ tag }: Version, root = repositoryRoot) {
  const modules = await readGoWorkspace(root)
  for (const module of modules) validateGoMod(module, tag)

  validateGoWork(await readWork(root), tag)
  console.error(`Go module dependencies and workspace match ${tag}`)
}

/** Check inputs before either ecosystem starts updating version files. */
export async function planGoPreparation(
  release: Version,
  root = repositoryRoot
) {
  const version = release.tag
  const modules = await readGoWorkspace(root)
  const workspace = await readWork(root)
  const { path: published } = publishedGoModule

  for (const module of modules) checkDistributable(module)
  validateWorkspaceShape(workspace)

  return async function prepareGoRelease() {
    for (const module of modules) {
      if (module.directory === '.') continue

      await captureProcess(
        'go',
        ['mod', 'edit', `-require=${published}@${version}`],
        path.join(root, module.directory),
        { env: { ...Bun.env, GOWORK: 'off' } }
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

    const edits = (workspace.Replace ?? []).map(
      item =>
        `-dropreplace=${published}${item.Old.Version ? '@' + item.Old.Version : ''}`
    )

    await editWork(root, [...edits, `-replace=${published}@${version}=.`])

    await checkGoRelease(release, root)
  }
}
