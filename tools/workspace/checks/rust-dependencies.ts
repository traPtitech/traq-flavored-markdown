import {
  buildDependencies,
  contractExporters,
  crateRestrictions
} from '../crate-policy.ts'
import type { CargoDependency } from '../infrastructure/cargo-metadata.ts'
import { type WorkspaceModule, workspaceModuleGraph } from '../module-graph.ts'

export function cargoDependencies(
  crate: string,
  dependencies: readonly CargoDependency[]
) {
  const normal: string[] = []

  for (const { name, kind, optional } of dependencies) {
    if (kind === 'dev') continue

    if (kind === 'build') {
      if (!buildDependencies[crate]?.includes(name)) {
        throw new Error(`${crate}: disallowed build dependency ${name}`)
      }

      continue
    }

    if (kind !== null && kind !== 'normal') {
      throw new Error(`${crate}: unexpected dependency kind ${kind}`)
    }

    if (name === 'markdown-contract-export') {
      if (!optional || !contractExporters.has(crate)) {
        throw new Error(`${crate}: disallowed contract dependency ${name}`)
      }

      continue
    }

    if (name === 'markdown-contract-cli') {
      throw new Error(`${crate}: disallowed CLI dependency ${name}`)
    }

    normal.push(name)
  }

  return normal
}

export function validateCrateDependencies(crates: readonly WorkspaceModule[]) {
  const names = new Set(crates.map(crate => crate.name))
  const modules = crates.map(crate => ({
    ...crate,
    dependencies: crate.dependencies.filter(name => names.has(name))
  }))

  workspaceModuleGraph(modules)

  for (const crate of modules) {
    validateCapabilities(crate.name, new Set(crate.dependencies))
  }
}

export function validateCapabilities(
  name: string,
  dependencies: ReadonlySet<string>
) {
  for (const tool of ['markdown-contract-export', 'markdown-contract-cli']) {
    if (dependencies.has(tool)) {
      throw new Error(
        `${name}: contract tooling in runtime dependencies: ${tool}`
      )
    }
  }

  for (const forbidden of crateRestrictions[name] ?? []) {
    if (dependencies.has(forbidden)) {
      throw new Error(`${name}: disallowed capability dependency ${forbidden}`)
    }
  }
}
