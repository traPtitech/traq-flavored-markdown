import { $ } from 'bun'

import { checkGeneratedOwner } from '../checks/generated.ts'
import { type NpmOwner } from '../descriptor.ts'
import { createBindingGeneration } from '../generation/bindings.ts'
import { bindingOwners } from '../generation/registry.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { packageRoot } from '../paths.ts'
import { cleanBuildOutput } from './outputs.ts'
import { type BuildGraph, type BuildMode, workspaceTasks } from './plan.ts'
import { runTasks } from './tasks.ts'

export async function readBuildGraph(): Promise<BuildGraph> {
  const { graph, manifests } = await readNpmPackageGraph()

  for (const name of graph.order) {
    if (!manifests[name].scripts?.['build:ts']) {
      throw new Error(`Missing build:ts script for ${name}`)
    }
  }

  const styles = new Set(
    graph.order.filter(name => manifests[name].scripts?.['build:styles'])
  )

  return {
    order: graph.order,
    dependencies: graph.dependencies,
    styles,
    bindings: new Set(bindingOwners)
  }
}

export async function buildWorkspace({
  mode = 'all',
  packages
}: { mode?: BuildMode; packages?: NpmOwner[] } = {}) {
  const graph = await readBuildGraph()
  const generation = createBindingGeneration()
  const tasks = workspaceTasks(
    graph,
    {
      contracts: name => checkGeneratedOwner(name, generation),

      prepare: name =>
        cleanBuildOutput(
          packageRoot(name),
          mode === 'typescript' ? 'typescript' : 'all'
        ),

      typescript: name => $.cwd(packageRoot(name))`${Bun.argv[0]} run build:ts`,

      styles: name => $.cwd(packageRoot(name))`${Bun.argv[0]} run build:styles`,
      wasm: async () => {
        const { buildTraqWasm } =
          await import('../../../packages/runtimes/traq/scripts/wasm/artifacts.ts')

        return buildTraqWasm(
          await generation.runtimeContract(),
          mode === 'check-generated'
        )
      }
    },
    mode
  )

  const target = mode === 'typescript' ? 'typescript' : 'build'

  await runTasks(
    tasks,
    (packages ?? graph.order).map(name => `${target}:${name}`)
  )
}
