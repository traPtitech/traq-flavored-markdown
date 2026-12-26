import path from 'node:path'

import {
  type WorkspaceOwner,
  allowsOwner,
  owners,
  workspaceOwners
} from './descriptor.ts'
import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from './infrastructure/json.ts'
import { readPackageManifest } from './infrastructure/npm-manifest.ts'
import { captureProcess } from './infrastructure/process.ts'
import {
  type PackageName,
  packageNames,
  packageRoot,
  repositoryRoot
} from './paths.ts'

type DependencyGraph<Name extends string> = {
  order: Name[]
  dependencies: ReadonlyMap<Name, ReadonlySet<Name>>
  allows(source: Name, destination: Name): boolean
}

export function dependencyGraph<Name extends string>(
  entries: Iterable<readonly [Name, Iterable<Name>]>
): DependencyGraph<Name> {
  const dependencies = new Map<Name, ReadonlySet<Name>>()

  for (const [name, required] of entries) {
    if (dependencies.has(name)) throw new Error(`Duplicate package: ${name}`)

    dependencies.set(name, new Set(required))
  }

  const order: Name[] = []
  const active = new Set<Name>()
  const visited = new Set<Name>()

  function visit(name: Name) {
    if (active.has(name)) {
      throw new Error(`Circular package dependency: ${name}`)
    }

    if (visited.has(name)) return

    const required = dependencies.get(name)
    if (!required) throw new Error(`Unknown package dependency: ${name}`)

    active.add(name)
    for (const dependency of required) visit(dependency)
    active.delete(name)
    visited.add(name)
    order.push(name)
  }

  for (const name of dependencies.keys()) visit(name)

  const closure = new Map<Name, Set<Name>>()

  for (const name of order) {
    const allowed = new Set<Name>([name])

    for (const dependency of dependencies.get(name) ?? []) {
      allowed.add(dependency)

      for (const transitive of closure.get(dependency) ?? []) {
        allowed.add(transitive)
      }
    }

    closure.set(name, allowed)
  }

  return {
    order,
    dependencies,

    allows: (source, destination) =>
      closure.get(source)?.has(destination) ?? false
  }
}

export type NpmManifest = {
  name: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

type WorkspaceDependency = {
  section: 'peerDependencies' | 'dependencies'
  name: string
  version: string
  target: PackageName
}

export function npmPackageGraph(manifests: Record<PackageName, NpmManifest>) {
  const names = new Map<string, PackageName>()

  for (const owner of packageNames) {
    const name = manifests[owner]?.name
    if (!name) throw new Error(`Missing package manifest: ${owner}`)

    if (names.has(name)) throw new Error(`Duplicate npm package name: ${name}`)

    names.set(name, owner)
  }

  const declarations = new Map<PackageName, readonly WorkspaceDependency[]>()

  for (const owner of packageNames) {
    const dependencies: WorkspaceDependency[] = []

    for (const section of ['peerDependencies', 'dependencies'] as const) {
      for (const [name, version] of Object.entries(
        manifests[owner][section] ?? {}
      )) {
        const target = names.get(name)

        if (target) {
          dependencies.push({ section, name, version, target })
        } else if (name.startsWith('@traq-flavored-markdown/')) {
          throw new Error(
            `${owner}: unknown workspace dependency in ${section}: ${name}`
          )
        }
      }
    }

    declarations.set(owner, dependencies)
  }

  const workspaceDependencies = (owner: PackageName) =>
    declarations.get(owner) ?? []

  const graph = dependencyGraph(
    packageNames.map(
      owner =>
        [
          owner,
          workspaceDependencies(owner).map(dependency => dependency.target)
        ] as const
    )
  )

  for (const owner of packageNames) {
    for (const { target, section } of workspaceDependencies(owner)) {
      if (target === owner || !allowsOwner(owner, target)) {
        throw new Error(`${owner}: upward npm dependency ${target}`)
      }

      if (owner !== 'runtime-traq' && section === 'dependencies') {
        throw new Error(`${owner}: internal packages must be peer dependencies`)
      }
    }
  }

  return { ...graph, workspaceDependencies }
}

export async function readPackageManifests(root = repositoryRoot) {
  return Object.fromEntries(
    await Promise.all(
      packageNames.map(
        async name =>
          [
            name,
            await readPackageManifest(
              path.join(
                root,
                path.relative(repositoryRoot, packageRoot(name)),
                'package.json'
              )
            )
          ] as const
      )
    )
  ) as Record<PackageName, Awaited<ReturnType<typeof readPackageManifest>>>
}

export async function readNpmPackageGraph(root = repositoryRoot) {
  const manifests = await readPackageManifests(root)
  return { manifests, graph: npmPackageGraph(manifests) }
}

export function packageOwner(directory: string): WorkspaceOwner | undefined {
  for (const name of workspaceOwners) {
    const relative = path.relative(
      path.join(repositoryRoot, owners[name].directory),
      directory
    )
    if (
      relative === '' ||
      (relative !== '..' &&
        !relative.startsWith('..' + path.sep) &&
        !path.isAbsolute(relative))
    ) {
      return name
    }
  }
}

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
