import {
  type WorkspaceOwner,
  allowsOwner,
  crateDependencyExceptions,
  crateRestrictions
} from './descriptor.ts'
import { dependencyGraph } from './package-graph.ts'

export type WorkspaceModule = {
  name: string
  owner: WorkspaceOwner
  dependencies: readonly string[]
}

/** Check actual module edges and transitive capabilities against explicit policy. */
export function validateModules(
  modules: readonly WorkspaceModule[],
  checkCapabilities = true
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
    for (const name of graph.dependencies.get(module.name) ?? []) {
      const destination = byName.get(name)
      if (!destination) throw new Error(`Unknown workspace dependency: ${name}`)

      if (
        !allowsOwner(module.owner, destination.owner) &&
        !crateDependencyExceptions[module.name]?.includes(name)
      ) {
        throw new Error(`${module.name}: disallowed owner dependency ${name}`)
      }
    }

    for (const forbidden of checkCapabilities
      ? (crateRestrictions[module.name] ?? [])
      : []) {
      if (graph.allows(module.name, forbidden)) {
        throw new Error(
          `${module.name}: disallowed capability dependency ${forbidden}`
        )
      }
    }
  }

  return graph
}

const featureEngines = {
  syntax: 'markdown-parser',
  text: 'markdown-renderer'
} as const

type Feature = keyof typeof featureEngines
const featureAssembly = 'traq-markdown-features'

export function* capabilityChecks() {
  for (const name of Object.keys(crateRestrictions)) {
    yield { name, features: [] as Feature[] }

    if (name === featureAssembly) {
      const features = Object.keys(featureEngines) as Feature[]

      for (const feature of features) {
        yield { name, features: [feature] }
      }

      yield { name, features }
    }
  }
}

export function validateCapabilities(
  name: string,
  dependencies: ReadonlySet<string>,
  features: readonly Feature[] = []
) {
  const allowed = new Set<string>()
  if (name === featureAssembly) {
    for (const feature of features) {
      allowed.add(featureEngines[feature])
    }
  }

  for (const forbidden of crateRestrictions[name] ?? []) {
    if (!allowed.has(forbidden) && dependencies.has(forbidden)) {
      throw new Error(`${name}: disallowed capability dependency ${forbidden}`)
    }
  }
}
