import path from 'node:path'

import { dependencyGraph } from './dependency-graph.ts'
import {
  type WorkspaceOwner,
  allowsOwner,
  owners,
  workspaceOwners
} from './descriptor.ts'
import { readPackageManifest } from './infrastructure/npm-manifest.ts'
import {
  type PackageName,
  packageNames,
  packageRoot,
  repositoryRoot
} from './paths.ts'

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
