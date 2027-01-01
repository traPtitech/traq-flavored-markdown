import path from 'node:path'

import { type NpmOwner, npmOwners, npmPackageName } from './descriptor.ts'
import { readPackageManifest } from './infrastructure/npm-manifest.ts'
import { workspaceModuleGraph } from './module-graph.ts'
import { packagePath, repositoryRoot } from './paths.ts'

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
  target: NpmOwner
}

export function npmPackageGraph(manifests: Record<NpmOwner, NpmManifest>) {
  const ownerByName = new Map<string, NpmOwner>()

  for (const owner of npmOwners) {
    const name = manifests[owner]?.name
    if (!name) throw new Error(`Missing package manifest: ${owner}`)

    const expected = npmPackageName(owner)

    if (name !== expected) {
      throw new Error(`${owner}: expected npm package ${expected}, got ${name}`)
    }

    if (ownerByName.has(name)) {
      throw new Error(`Duplicate npm package name: ${name}`)
    }

    ownerByName.set(name, owner)
  }

  const declarations = new Map<NpmOwner, readonly WorkspaceDependency[]>()

  for (const owner of npmOwners) {
    const dependencies: WorkspaceDependency[] = []

    for (const section of ['peerDependencies', 'dependencies'] as const) {
      for (const [name, version] of Object.entries(
        manifests[owner][section] ?? {}
      )) {
        const target = ownerByName.get(name)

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

  const workspaceDependencies = (owner: NpmOwner) =>
    declarations.get(owner) ?? []

  const graph = workspaceModuleGraph(
    npmOwners.map(owner => ({
      name: owner,
      owner,
      dependencies: workspaceDependencies(owner).map(
        dependency => dependency.target
      )
    }))
  )

  for (const owner of npmOwners) {
    for (const { section } of workspaceDependencies(owner)) {
      if (owner !== 'runtime-traq' && section === 'dependencies') {
        throw new Error(`${owner}: internal packages must be peer dependencies`)
      }
    }
  }

  if (Object.keys(manifests.sdk.dependencies ?? {}).length) {
    throw new Error('sdk: runtime dependencies are not allowed')
  }

  return { ...graph, workspaceDependencies }
}

export async function readPackageManifests(root = repositoryRoot) {
  return Object.fromEntries(
    await Promise.all(
      npmOwners.map(
        async name =>
          [
            name,
            await readPackageManifest(
              path.join(root, packagePath(name, 'package.json'))
            )
          ] as const
      )
    )
  ) as Record<NpmOwner, Awaited<ReturnType<typeof readPackageManifest>>>
}

export async function readNpmPackageGraph(root = repositoryRoot) {
  const manifests = await readPackageManifests(root)
  return { manifests, graph: npmPackageGraph(manifests) }
}

export type NpmWorkspace = Awaited<ReturnType<typeof readNpmPackageGraph>>
