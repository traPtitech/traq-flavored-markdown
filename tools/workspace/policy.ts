import {
  buildDependencies,
  contractExporters,
  crateRestrictions,
  grammarCrate
} from './crate-policy.ts'
import { type WorkspaceOwner, allowsOwner } from './descriptor.ts'
import { dependencyGraph } from './package-graph.ts'

export type WorkspaceModule = {
  name: string
  owner: WorkspaceOwner
  dependencies: readonly string[]
}

const featureCapabilities = {
  syntax: ['markdown-parser', grammarCrate],
  text: ['markdown-renderer']
} as const

type Feature = keyof typeof featureCapabilities
const allFeatures = Object.keys(featureCapabilities) as Feature[]
const featureAssembly = 'traq-markdown-features'

export function cargoDependencies(
  crate: string,
  dependencies: readonly {
    name: string
    kind: string | null
    optional: boolean
  }[]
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

/** Check actual module edges and transitive capabilities against explicit policy. */
export function validateModules(
  modules: readonly WorkspaceModule[],
  checkTransitiveCapabilities = true
) {
  const byName = new Map(modules.map(module => [module.name, module]))

  const graph = dependencyGraph(
    modules.map(
      module =>
        [
          module.name,
          module.dependencies.filter(dependency => byName.has(dependency))
        ] as const
    )
  )

  for (const module of modules) {
    const dependencies =
      graph.dependencies.get(module.name) ?? new Set<string>()

    for (const name of dependencies) {
      const destination = byName.get(name)
      if (!destination) throw new Error(`Unknown workspace dependency: ${name}`)

      if (!allowsOwner(module.owner, destination.owner)) {
        throw new Error(`${module.name}: disallowed owner dependency ${name}`)
      }
    }

    // Cargo metadata includes optional edges omitted from individual feature trees.
    validateCapabilities(module.name, dependencies, allFeatures)
    if (!checkTransitiveCapabilities) continue

    for (const forbidden of crateRestrictions[module.name] ?? []) {
      if (graph.allows(module.name, forbidden)) {
        throw new Error(
          `${module.name}: disallowed capability dependency ${forbidden}`
        )
      }
    }
  }

  return graph
}

export function* capabilityChecks() {
  for (const name of Object.keys(crateRestrictions)) {
    yield { name, features: [] as Feature[] }

    if (name === featureAssembly) {
      for (const feature of allFeatures) {
        yield { name, features: [feature] }
      }

      yield { name, features: allFeatures }
    }
  }
}

export function validateCapabilities(
  name: string,
  dependencies: ReadonlySet<string>,
  features: readonly Feature[] = []
) {
  for (const tool of ['markdown-contract-export', 'markdown-contract-cli']) {
    if (dependencies.has(tool)) {
      throw new Error(
        `${name}: contract tooling in runtime dependencies: ${tool}`
      )
    }
  }

  const allowed = new Set<string>(
    name === featureAssembly
      ? features.flatMap<string>(feature => featureCapabilities[feature])
      : []
  )

  for (const forbidden of crateRestrictions[name] ?? []) {
    if (!allowed.has(forbidden) && dependencies.has(forbidden)) {
      throw new Error(`${name}: disallowed capability dependency ${forbidden}`)
    }
  }
}
