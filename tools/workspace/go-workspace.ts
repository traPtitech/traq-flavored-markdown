import path from 'node:path'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../infrastructure/json.ts'
import { captureProcess } from './infrastructure/process.ts'
import { repositoryRoot } from './paths.ts'

type GoMod = {
  Module: { Path: string }
  Require: { Path: string; Version: string }[] | null
  Replace: unknown[] | null
}

async function readGoMod(root: string, directory: string): Promise<GoMod> {
  const stdout = await captureProcess(
    'go',
    ['mod', 'edit', '-json'],
    path.join(root, directory),
    {
      env: { ...process.env, GOWORK: 'off' }
    }
  )

  const location = directory + ': go mod edit -json'
  const value = jsonObject(parseJson(stdout, location), location)
  const module = jsonObject(value.Module, location + '.Module')
  const require =
    value.Require === null || value.Require === undefined
      ? null
      : jsonArray(value.Require, location + '.Require')

  return {
    Module: { Path: jsonString(module.Path, location + '.Module.Path') },
    Require:
      require?.map((item, index) => {
        const at = location + '.Require[' + index + ']'
        const requirement = jsonObject(item, at)
        return {
          Path: jsonString(requirement.Path, at + '.Path'),
          Version: jsonString(requirement.Version, at + '.Version')
        }
      }) ?? null,
    Replace:
      value.Replace === null || value.Replace === undefined
        ? null
        : jsonArray(value.Replace, location + '.Replace')
  }
}

export const privateGoModules = [
  {
    directory: 'examples/traq/go',
    path: 'traq-markdown-example'
  },
  {
    directory: 'tests/integration/go',
    path: 'traq-markdown-integration'
  }
] as const

export const publishedGoModule = {
  directory: '.',
  path: 'github.com/traPtitech/traq-flavored-markdown'
} as const

export const goModules = [publishedGoModule, ...privateGoModules]

export async function readGoWorkspace(root = repositoryRoot) {
  return Promise.all(
    goModules.map(async module => {
      const manifest = await readGoMod(root, module.directory)
      if (manifest.Module.Path !== module.path) {
        throw new Error(`${module.directory}: unexpected Go module path`)
      }

      for (const dependency of manifest.Require ?? []) {
        if (dependency.Path.startsWith(publishedGoModule.path + '/')) {
          throw new Error(
            `${module.directory}: nested Go module ${dependency.Path}`
          )
        }

        if (privateGoModules.some(item => item.path === dependency.Path)) {
          throw new Error(
            `${module.directory}: dependency on a private Go module`
          )
        }
      }

      return { ...module, manifest }
    })
  )
}

export type GoModule = Awaited<ReturnType<typeof readGoWorkspace>>[number]
