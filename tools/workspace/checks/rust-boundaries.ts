import path from 'node:path'

import { crateRestrictions } from '../crate-policy.ts'
import {
  type WorkspaceCrate,
  readCargoWorkspace
} from '../infrastructure/cargo-metadata.ts'
import { captureProcess } from '../infrastructure/process.ts'
import type { WorkspaceModule } from '../module-graph.ts'
import { isWithin, packageOwner, repositoryRoot } from '../paths.ts'
import {
  cargoDependencies,
  validateCapabilities,
  validateCrateDependencies
} from './rust-dependencies.ts'

export function productionCrates(
  crates: readonly Pick<
    WorkspaceCrate,
    'name' | 'manifestPath' | 'dependencies'
  >[]
) {
  const modules: WorkspaceModule[] = []
  const packages = path.join(repositoryRoot, 'packages')

  for (const { name, manifestPath, dependencies } of crates) {
    if (!isWithin(packages, manifestPath)) continue

    const owner = packageOwner(path.dirname(manifestPath))
    if (!owner) {
      throw new Error(name + ': unknown crate owner for ' + manifestPath)
    }

    if (!Object.hasOwn(crateRestrictions, name)) {
      throw new Error(name + ': missing capability policy')
    }

    modules.push({
      name,
      owner,
      dependencies: cargoDependencies(name, dependencies)
    })
  }

  return modules
}

export function validateCargoTree(name: string, tree: string) {
  const names = tree
    .trim()
    .split(/\r?\n/)
    .map(line => line.split(' ')[0])
  if (names[0] !== name) throw new Error(name + ': unexpected cargo tree root')

  validateCapabilities(name, new Set(names))
}

export async function checkRustBoundaries() {
  const modules = productionCrates(readCargoWorkspace())
  validateCrateDependencies(modules)

  const names = new Set(modules.map(module => module.name))

  for (const name of Object.keys(crateRestrictions)) {
    if (!names.has(name)) throw new Error(name + ': missing production crate')
  }

  // Resolve each root separately so other workspace members cannot enable its optional dependencies.
  for (const name of names) {
    const tree = await captureProcess(
      'cargo',
      [
        'tree',
        '--locked',
        '--package',
        name,
        '--edges',
        'normal',
        '--prefix',
        'none',
        '--format',
        '{p}'
      ],
      repositoryRoot
    )

    validateCargoTree(name, tree)
  }
}
