import { $ } from 'bun'

import { checkGeneratedOwner } from '../checks/generated.ts'
import { type NpmOwner } from '../descriptor.ts'
import { createBindingGeneration, hasBindings } from '../generate.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { packageRoot } from '../paths.ts'
import { cleanBuildOutput } from './outputs.ts'
import { type Task, runTasks } from './tasks.ts'

type BuildMode = 'all' | 'check-generated' | 'typescript'

export async function readBuildGraph() {
  const { graph, manifests } = await readNpmPackageGraph()

  for (const name of graph.order) {
    if (!manifests[name].scripts?.['build:ts']) {
      throw new Error(`Missing build:ts script for ${name}`)
    }
  }

  const styles = new Set(
    graph.order.filter(name => manifests[name].scripts?.['build:styles'])
  )

  return { graph, styles }
}

/** Contract generation is an artifact prerequisite, scoped to the requested graph. */
export function workspaceTasks(
  graph: {
    order: readonly NpmOwner[]
    dependencies: ReadonlyMap<NpmOwner, ReadonlySet<NpmOwner>>
  },
  actions: {
    contracts: (name: NpmOwner) => Promise<unknown>
    prepare: (name: NpmOwner) => Promise<unknown>
    typescript: (name: NpmOwner) => Promise<unknown>
    styles: (name: NpmOwner) => Promise<unknown>
    wasm: () => Promise<unknown>
    metadata: () => Promise<unknown>
  },
  styles: ReadonlySet<NpmOwner>,
  mode: BuildMode = 'all'
) {
  const tasks = new Map<string, Task>()

  for (const name of graph.order) {
    const dependencies = [...(graph.dependencies.get(name) ?? [])]

    const contracts = mode !== 'typescript' && hasBindings(name)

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

    tasks.set(`build:${name}`, {
      dependencies: [
        `typescript:${name}`,
        ...dependencies.map(dependency => `build:${dependency}`),
        ...(styles.has(name) ? [`styles:${name}`] : []),
        ...(name === 'runtime-traq' ? ['metadata:runtime-traq'] : [])
      ],
      run: async () => {}
    })

    if (styles.has(name)) {
      tasks.set(`styles:${name}`, {
        dependencies: [
          `prepare:${name}`,
          ...dependencies
            .filter(dependency => styles.has(dependency))
            .map(dependency => `styles:${dependency}`)
        ],
        run: () => actions.styles(name)
      })
    }
  }

  if (mode === 'typescript' || !graph.dependencies.has('runtime-traq')) {
    return tasks
  }

  tasks.set('wasm:runtime-traq', {
    dependencies: [
      'contracts:sdk',
      'contracts:runtime-traq',
      'prepare:runtime-traq',
      'typescript:core'
    ],
    run: actions.wasm
  })

  tasks.set('metadata:runtime-traq', {
    dependencies: ['wasm:runtime-traq'],
    run: actions.metadata
  })

  return tasks
}

export async function buildWorkspace({
  mode = 'all',
  packages
}: { mode?: BuildMode; packages?: NpmOwner[] } = {}) {
  const { graph, styles } = await readBuildGraph()
  const generation = createBindingGeneration()
  const tasks = workspaceTasks(
    graph,
    {
      contracts: name => checkGeneratedOwner(name, generation.generateBindings),

      prepare: name =>
        cleanBuildOutput(
          packageRoot(name),
          mode === 'typescript' ? 'typescript' : 'all'
        ),

      typescript: name => $.cwd(packageRoot(name))`${Bun.argv[0]} run build:ts`,

      styles: name => $.cwd(packageRoot(name))`${Bun.argv[0]} run build:styles`,
      wasm: async () => {
        const { buildTraqWasm } =
          await import('../../../packages/runtimes/traq/scripts/wasm-artifacts.ts')

        return buildTraqWasm(
          await generation.runtimeContract(),
          mode === 'check-generated'
        )
      },
      metadata: async () => {
        const { writeWasmContract } =
          await import('../../../packages/runtimes/traq/scripts/wasm-contract.ts')
        return writeWasmContract()
      }
    },
    styles,
    mode
  )

  const target = mode === 'typescript' ? 'typescript' : 'build'

  await runTasks(
    tasks,
    (packages ?? graph.order).map(name => `${target}:${name}`)
  )
}
