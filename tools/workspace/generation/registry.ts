import { type NpmOwner, npmOwners, pluginOwners } from '../descriptor.ts'
import { planCoreContracts, planPluginContracts } from './contracts.ts'
import type { OutputManifest } from './output-manifest.ts'

type Planner =
  | { input: 'none'; plan: () => Promise<OutputManifest> }
  | { input: 'optional'; plan: (directory?: string) => Promise<OutputManifest> }
  | { input: 'runtime'; plan: (directory: string) => Promise<OutputManifest> }

const planners = new Map<NpmOwner, Planner>([
  ['core', { input: 'none', plan: planCoreContracts }],
  [
    'sdk',
    {
      input: 'optional',
      async plan(directory) {
        const { planSdkBindings } =
          await import('../../../packages/sdk/scripts/generate-bindings.ts')

        return planSdkBindings(directory)
      }
    }
  ],
  [
    'profile-traq',
    {
      input: 'none',
      async plan() {
        const { generateProfileBindings } =
          await import('../../../packages/profiles/traq/scripts/generate-bindings.ts')

        return generateProfileBindings()
      }
    }
  ],
  [
    'runtime-traq',
    {
      input: 'runtime',
      async plan(directory) {
        const { planTraqBindings } =
          await import('../../../packages/runtimes/traq/scripts/generate-bindings.ts')

        return planTraqBindings(directory)
      }
    }
  ]
])

for (const owner of pluginOwners) {
  planners.set(owner, { input: 'none', plan: () => planPluginContracts(owner) })
}

export const bindingOwners: readonly NpmOwner[] = npmOwners.filter(owner =>
  planners.has(owner)
)

export function bindingPlanner(owner: NpmOwner, input?: string) {
  const planner = planners.get(owner)
  if (!planner) throw new Error('No binding generator for ' + owner)
  if (input !== undefined && planner.input === 'none') {
    throw new Error(owner + ' does not accept a contracts directory')
  }

  return planner
}
