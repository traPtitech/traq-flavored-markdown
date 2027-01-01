import path from 'node:path'

import type { NpmOwner } from '../descriptor.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { repositoryRoot } from '../paths.ts'
import { OutputManifest, applyOutputManifest } from './output-manifest.ts'
import { bindingOwners, bindingPlanner } from './registry.ts'

async function exportRuntimeContract() {
  const { exportNodeContracts } =
    await import('../../../packages/runtimes/traq/scripts/node-contracts.ts')

  return exportNodeContracts()
}

type BindingRequest = {
  owner?: NpmOwner | undefined
  input?: string | undefined
  outputRoot?: string
}

/** Runtime bindings and Wasm share one contract export per build. */
export function createBindingGeneration(
  exportContract = exportRuntimeContract
) {
  let contract: Promise<string> | undefined
  const runtimeContract = () => (contract ??= exportContract())

  async function planBindings(owner: NpmOwner, input?: string) {
    const planner = bindingPlanner(owner, input)
    const directory = input === undefined ? undefined : path.resolve(input)

    switch (planner.input) {
      case 'none':
        return planner.plan()
      case 'optional':
        return planner.plan(directory)
      case 'runtime':
        return planner.plan(directory ?? (await runtimeContract()))
    }
  }

  async function generateBindings({
    owner,
    input,
    outputRoot = repositoryRoot
  }: BindingRequest = {}) {
    const plan = new OutputManifest()

    if (owner !== undefined) {
      plan.merge(await planBindings(owner, input))
    } else {
      if (input !== undefined) {
        throw new Error('A contracts directory requires a binding owner')
      }

      const { graph } = await readNpmPackageGraph()

      for (const target of graph.order) {
        if (!bindingOwners.includes(target)) continue
        plan.merge(await planBindings(target))
      }
    }

    await applyOutputManifest(outputRoot, plan)

    return plan
  }

  async function generateWorkspace() {
    await generateBindings()

    const { generateBundledWasm } =
      await import('../../../packages/runtimes/traq/scripts/wasm/artifacts.ts')

    await generateBundledWasm(await runtimeContract())
  }

  return { planBindings, generateBindings, runtimeContract, generateWorkspace }
}
