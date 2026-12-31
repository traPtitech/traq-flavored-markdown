import path from 'node:path'

import { type NpmOwner, owners } from '../descriptor.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import {
  type NpmManifest,
  npmPackageGraph,
  readPackageManifests
} from '../package-graph.ts'
import { repositoryRoot } from '../paths.ts'
import type { Version } from './version.ts'

export const registry = 'https://registry.npmjs.org'

export type Manifest = NpmManifest & {
  version: string
  private?: boolean
  publishConfig?: { access?: string; registry?: string }
}

type ReleaseWorkspace = {
  root: Manifest
  packages: Record<NpmOwner, Manifest>
}

export const validateWorkspace = (
  workspace: ReleaseWorkspace,
  target?: Version
) => {
  const version = target?.npm
  if (
    workspace.root.name !== 'traq-flavored-markdown' ||
    workspace.root.private !== true ||
    (version !== undefined && workspace.root.version !== version)
  ) {
    throw new Error('root manifest does not match the synchronized release')
  }

  const graph = npmPackageGraph(workspace.packages)

  for (const name of graph.order) {
    const manifest = workspace.packages[name]
    if (
      manifest.private !== undefined ||
      manifest.publishConfig?.access !== 'public' ||
      manifest.publishConfig.registry !== registry ||
      (version !== undefined && manifest.version !== version)
    ) {
      throw new Error(
        `${name} manifest does not match the synchronized release`
      )
    }

    if (version === undefined) continue

    for (const dependency of graph.workspaceDependencies(name)) {
      if (dependency.version !== version) {
        throw new Error(
          `${name} ${dependency.section}.${dependency.name} is ${dependency.version}, expected ${version}`
        )
      }
    }
  }

  const packages = graph.order.map(owner => ({
    owner,
    name: workspace.packages[owner].name,
    directory: owners[owner].directory
  }))

  return { packages, graph }
}

export const readWorkspace = async () => ({
  root: await readPackageManifest(path.join(repositoryRoot, 'package.json')),
  packages: await readPackageManifests()
})
