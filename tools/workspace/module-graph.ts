import { dependencyGraph } from './dependency-graph.ts'
import { type WorkspaceOwner, allowsOwner } from './descriptor.ts'

export type WorkspaceModule<Name extends string = string> = {
  name: Name
  owner: WorkspaceOwner
  dependencies: readonly Name[]
}

/** Language adapters supply only dependencies within the workspace. */
export function workspaceModuleGraph<Name extends string>(
  modules: readonly WorkspaceModule<Name>[]
) {
  const byName = new Map(modules.map(module => [module.name, module]))

  const graph = dependencyGraph(
    modules.map(module => [module.name, module.dependencies] as const)
  )

  for (const module of modules) {
    for (const name of module.dependencies) {
      const target = byName.get(name)!

      if (!allowsOwner(module.owner, target.owner)) {
        throw new Error(
          `${module.name}: disallowed owner dependency ${name} (${module.owner} -> ${target.owner})`
        )
      }
    }
  }

  return graph
}
