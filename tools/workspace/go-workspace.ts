import path from 'node:path'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../infrastructure/json.ts'
import { allowsOwner, owners, workspaceOwners } from './descriptor.ts'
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

function goOwner(pkg: string) {
  return workspaceOwners.find(owner => {
    const prefix = `${publishedGoModule.path}/${owners[owner].directory}/go`
    return pkg === prefix || pkg.startsWith(prefix + '/')
  })
}

// The workspace has one distribution module. Production imports define the architectural boundaries.
export async function validateGoOwnership(root = repositoryRoot) {
  const imports = await captureProcess(
    'go',
    [
      'list',
      '-f',
      '{{.ImportPath}} {{join .Imports " "}}',
      './packages/...',
      '.'
    ],
    root,
    { env: { ...process.env, GOWORK: 'off' } }
  )

  for (const line of imports.trim().split(/\r?\n/)) {
    const [pkg, ...dependencies] = line.trim().split(' ')
    const owner = goOwner(pkg)
    if (pkg !== publishedGoModule.path && !owner) {
      throw new Error(`Unknown Go package: ${pkg}`)
    }

    for (const dependency of dependencies) {
      if (
        dependency !== publishedGoModule.path &&
        !dependency.startsWith(publishedGoModule.path + '/')
      ) {
        continue
      }
      const other = goOwner(dependency)
      if (!other || (owner && !allowsOwner(owner, other))) {
        throw new Error(`${pkg}: upward Go dependency ${dependency}`)
      }
    }
  }
}
