import path from 'node:path'

import { planSdkBindings } from '../../packages/sdk/scripts/generate-bindings.ts'
import {
  OutputManifest,
  applyOutputManifest
} from '../contracts/io/output-manifest.ts'
import { type ContractPackage, nodeGroups } from '../contracts/model/groups.ts'
import { bindingOwners, hasBindings } from './descriptor.ts'
import {
  planCoreContracts,
  planPluginContracts
} from './generation/contracts.ts'
import { readJson } from './infrastructure/json.ts'
import { readNpmPackageGraph } from './package-graph.ts'
import { type PackageName, repositoryRoot } from './paths.ts'

const contractPackages: ReadonlySet<string> = new Set(
  Object.values(nodeGroups).map(group => group.owner)
)

const isContractPackage = (name: string): name is ContractPackage =>
  contractPackages.has(name)

async function exportTraqContract() {
  const { exportNodeContracts } =
    await import('../../packages/runtimes/traq/scripts/node-contracts.ts')
  return exportNodeContracts()
}

/** Profile, runtime and Wasm consume the same export within a build. */
export function createBindingGeneration() {
  let contract: Promise<string> | undefined
  const traqContract = () => (contract ??= exportTraqContract())

  async function generateBindings(
    packageName?: PackageName,
    input?: string,
    outputRoot = repositoryRoot
  ) {
    const owners = packageName
      ? [packageName]
      : (await readNpmPackageGraph()).graph.order
    const plan = new OutputManifest()

    for (const owner of owners) {
      const directory = input
        ? path.resolve(input)
        : owner === 'profile-traq' || owner === 'runtime-traq'
          ? await traqContract()
          : undefined
      plan.merge(await planBindings(owner, directory))
    }

    await applyOutputManifest(outputRoot, plan)
    return plan
  }

  return { generateBindings, traqContract }
}

async function planBindings(packageName: PackageName, input?: string) {
  if (packageName === 'core') return planCoreContracts()

  if (packageName === 'profile-traq') {
    const { planProfileBindings } =
      await import('../../packages/profiles/traq/scripts/generate-bindings.ts')
    if (!input) throw new Error('Missing resolved traQ contract')
    return planProfileBindings(await readJson(path.join(input, 'recipes.json')))
  }

  if (!hasBindings(packageName)) {
    return new OutputManifest()
  }

  if (packageName === 'sdk') {
    return planSdkBindings(input)
  }

  if (packageName === 'runtime-traq') {
    const { planTraqBindings } =
      await import('../../packages/runtimes/traq/scripts/generate-bindings.ts')
    return planTraqBindings(input)
  }

  if (isContractPackage(packageName)) {
    return planPluginContracts(packageName)
  }

  throw new Error('Unknown generation target: ' + packageName)
}

export async function generateBindings(
  packageName?: PackageName,
  input?: string,
  outputRoot = repositoryRoot
) {
  return createBindingGeneration().generateBindings(
    packageName,
    input,
    outputRoot
  )
}

export async function generateWorkspace() {
  const generation = createBindingGeneration()
  await generation.generateBindings()

  const { generateBundledWasm } =
    await import('../../packages/runtimes/traq/scripts/build.ts')
  await generateBundledWasm(await generation.traqContract())
}

export async function main() {
  const [owner, input, ...rest] = Bun.argv.slice(2)
  if (
    rest.length ||
    (owner !== undefined && !hasBindings(owner)) ||
    (input !== undefined && owner !== 'sdk' && owner !== 'runtime-traq')
  ) {
    throw new Error(
      `usage: bun scripts/generate-bindings.ts [${bindingOwners.join('|')}] [contracts-dir]`
    )
  }

  await generateBindings(owner, input)
}

if (import.meta.main) await main()
