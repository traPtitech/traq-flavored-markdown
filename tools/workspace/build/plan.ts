import type { DependencyGraph } from '../dependency-graph.ts'
import type { NpmOwner } from '../descriptor.ts'
import type { Task } from './tasks.ts'

export type BuildMode = 'all' | 'check-generated' | 'typescript'

export type BuildGraph = Pick<
  DependencyGraph<NpmOwner>,
  'order' | 'dependencies'
> & {
  bindings: ReadonlySet<NpmOwner>
  styles: ReadonlySet<NpmOwner>
}

type BuildActions = {
  contracts: (name: NpmOwner) => Promise<unknown>
  prepare: (name: NpmOwner) => Promise<unknown>
  typescript: (name: NpmOwner) => Promise<unknown>
  styles: (name: NpmOwner) => Promise<unknown>
  wasm: () => Promise<unknown>
}

export function workspaceTasks(
  graph: BuildGraph,
  actions: BuildActions,
  mode: BuildMode = 'all'
) {
  const tasks = new Map<string, Task>()

  for (const name of graph.order) {
    const dependencies = [...(graph.dependencies.get(name) ?? [])]

    const contracts = mode !== 'typescript' && graph.bindings.has(name)

    if (contracts) {
      tasks.set(`contracts:${name}`, {
        dependencies: [],
        run: () => actions.contracts(name)
      })
    }

    tasks.set(`prepare:${name}`, {
      dependencies: [],
      run: () => actions.prepare(name)
    })

    tasks.set(`typescript:${name}`, {
      dependencies: [
        ...(contracts ? [`contracts:${name}`] : []),
        `prepare:${name}`,
        ...dependencies.map(dependency => `typescript:${dependency}`)
      ],
      run: () => actions.typescript(name)
    })

    if (mode === 'typescript') continue

    const artifacts = [
      `typescript:${name}`,
      ...dependencies.map(dependency => `build:${dependency}`)
    ]

    if (graph.styles.has(name)) {
      artifacts.push(`styles:${name}`)
      tasks.set(`styles:${name}`, {
        dependencies: [
          `prepare:${name}`,
          ...dependencies
            .filter(dependency => graph.styles.has(dependency))
            .map(dependency => `styles:${dependency}`)
        ],
        run: () => actions.styles(name)
      })
    }

    if (name === 'runtime-traq') {
      artifacts.push(`wasm:${name}`)
      tasks.set(`wasm:${name}`, {
        dependencies: [
          'contracts:sdk',
          `contracts:${name}`,
          `prepare:${name}`,
          'typescript:core'
        ],
        run: actions.wasm
      })
    }

    tasks.set(`build:${name}`, { dependencies: artifacts })
  }

  return tasks
}
