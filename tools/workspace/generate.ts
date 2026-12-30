import path from 'node:path'

import { planSdkBindings } from '../../packages/sdk/scripts/generate-bindings.ts'
import {
  OutputManifest,
  applyOutputManifest
} from '../contracts/io/output-manifest.ts'
import { nodeGroups } from '../contracts/model/groups.ts'
import { type NpmOwner, isNpmOwner, npmOwners } from './descriptor.ts'
import {
  planCoreContracts,
  planPluginContracts
} from './generation/contracts.ts'
import { readNpmPackageGraph } from './package-graph.ts'
import { repositoryRoot } from './paths.ts'

type BindingPlanner = (
  runtimeContract: () => Promise<string>,
  input?: string
) => Promise<OutputManifest>

const planners: Partial<Record<NpmOwner, BindingPlanner>> = {
  core: planCoreContracts,
  sdk: (_, input) => planSdkBindings(input),
  async 'profile-traq'() {
    const { generateProfileBindings } =
      await import('../../packages/profiles/traq/scripts/generate-bindings.ts')

    return generateProfileBindings()
  },
  async 'runtime-traq'(runtimeContract, input) {
    const { planTraqBindings } =
      await import('../../packages/runtimes/traq/scripts/generate-bindings.ts')

    return planTraqBindings(input ?? (await runtimeContract()))
  }
}

for (const { owner } of Object.values(nodeGroups)) {
  planners[owner] = () => planPluginContracts(owner)
}

export const hasBindings = (owner: NpmOwner) => Object.hasOwn(planners, owner)

async function exportRuntimeContract() {
  const { exportNodeContracts } =
    await import('../../packages/runtimes/traq/scripts/node-contracts.ts')
  return exportNodeContracts()
}

/** Runtime bindings and Wasm share one contract export per build. */
export function createBindingGeneration() {
  let contract: Promise<string> | undefined
  const runtimeContract = () => (contract ??= exportRuntimeContract())

  async function planBindings(owner: NpmOwner, input?: string) {
    const plan = planners[owner]
    return plan ? plan(runtimeContract, input) : new OutputManifest()
  }

  async function generateBindings(
    target?: NpmOwner,
    input?: string,
    outputRoot = repositoryRoot
  ) {
    const owners = target ? [target] : (await readNpmPackageGraph()).graph.order
    const plan = new OutputManifest()

    const directory = input ? path.resolve(input) : undefined

    for (const owner of owners) {
      plan.merge(await planBindings(owner, directory))
    }

    await applyOutputManifest(outputRoot, plan)
    return plan
  }

  return { planBindings, generateBindings, runtimeContract }
}

export async function generateBindings(
  target?: NpmOwner,
  input?: string,
  outputRoot = repositoryRoot
) {
  return createBindingGeneration().generateBindings(target, input, outputRoot)
}

export async function generateWorkspace() {
  const generation = createBindingGeneration()
  await generation.generateBindings()

  const { generateBundledWasm } =
    await import('../../packages/runtimes/traq/scripts/wasm-artifacts.ts')

  await generateBundledWasm(await generation.runtimeContract())
}

async function main() {
  const [mode, owner, input, ...rest] = Bun.argv.slice(2)
  if (mode === undefined) return generateWorkspace()

  if (
    mode !== '--bindings' ||
    rest.length ||
    (owner !== undefined && (!isNpmOwner(owner) || !hasBindings(owner))) ||
    (input !== undefined && owner !== 'sdk' && owner !== 'runtime-traq')
  ) {
    throw new Error(
      `usage: bun run generate:bindings [${npmOwners.filter(hasBindings).join('|')}] [contracts-dir]`
    )
  }

  await generateBindings(owner, input)
}

if (import.meta.main) await main()
