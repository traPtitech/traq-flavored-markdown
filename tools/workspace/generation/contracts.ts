import path from 'node:path'

import { goFrame } from '../../contracts/emitters/frame.ts'
import { goNodes as contractGoNodes } from '../../contracts/emitters/go.ts'
import { kotlinContracts } from '../../contracts/emitters/kotlin.ts'
import {
  goLimits,
  kotlinLimits,
  tsLimits
} from '../../contracts/emitters/limits.ts'
import { nodeFiles } from '../../contracts/emitters/nodes.ts'
import { pluginSyntax } from '../../contracts/emitters/syntax.ts'
import { readManifest, runCommand } from '../../contracts/io/io.ts'
import { OutputManifest } from '../../contracts/io/output-manifest.ts'
import {
  type ContractPackage,
  assertNodeGroup,
  nodeGroup,
  nodeGroups
} from '../../contracts/model/groups.ts'
import type { ResolvedSchema } from '../../contracts/model/ir.ts'
import {
  parseCoreManifest,
  parsePluginManifest
} from '../../contracts/model/manifest.ts'
import {
  cargoTargetDirectory,
  kotlinSource,
  packagePath,
  repositoryRoot
} from '../paths.ts'

const runCargo = (command: string[]) =>
  runCommand(command, repositoryRoot).env({
    ...Bun.env,
    CARGO_TARGET_DIR: cargoTargetDirectory()
  })

export async function planCoreContracts() {
  const input = path.join(cargoTargetDirectory(), 'core-contracts')

  await runCargo([
    'cargo',
    'run',
    '--locked',
    '-p',
    'markdown-contract-cli',
    '--bin',
    'export-core-contracts',
    '--',
    input
  ])

  const { documentFormat, limits } = await readManifest(
    input,
    parseCoreManifest
  )
  const plan = new OutputManifest()

  plan.add(
    'core',
    kotlinSource('core', 'core/GeneratedLimits.kt'),
    kotlinLimits(limits)
  )
  plan.add(
    'core',
    'packages/core/typescript/src/generated/limits.ts',
    tsLimits(limits)
  )
  plan.add('core', 'packages/core/go/ast/generated_limits.go', goLimits(limits))

  plan.add(
    'core',
    'packages/core/go/contract/generated_frame.go',
    goFrame(documentFormat)
  )
  return plan
}

async function generateContractGroup(owner: ContractPackage, group: string) {
  const metadata = nodeGroup(group)

  if (metadata.owner !== owner) {
    throw new Error(`Node contract group ${group} does not belong to ${owner}`)
  }

  const input = path.join(cargoTargetDirectory(), 'typescript-contracts', group)

  await runCargo([
    'cargo',
    'run',
    '--locked',
    '-p',
    'markdown-contract-cli',
    '--bin',
    'export-plugin-contracts',
    '--',
    group,
    input
  ])

  const manifest = await readManifest(input, value =>
    parsePluginManifest(value, group)
  )
  assertNodeGroup(group, manifest.nodes)

  const entries: [string, ResolvedSchema][] = Object.entries(
    manifest.nodes
  ).map(([key, node]) => [key, node.schema])

  const plan = new OutputManifest()

  plan.add(
    owner,
    kotlinSource(owner, `plugins/${group}/GeneratedNodes.kt`),
    kotlinContracts(
      'plugins.' + group,
      entries.map(([, schema]) => schema),
      { nodes: manifest.nodes }
    )
  )

  plan.add(
    owner,
    packagePath(owner, metadata.goGeneratedPath),
    contractGoNodes(
      entries,
      group,
      Object.fromEntries(
        Object.entries(manifest.nodes).map(([key, node]) => [
          key,
          node.structure
        ])
      )
    )
  )

  const typescript = nodeFiles(manifest).get(`${group}.ts`)

  if (typescript === undefined) {
    throw new Error('Missing TypeScript node group: ' + group)
  }

  plan.add(
    owner,
    packagePath(owner, metadata.typescriptGeneratedPath),
    typescript
  )

  const syntax = pluginSyntax(manifest.syntax)

  plan.add(
    owner,
    packagePath(owner, 'typescript/src/syntax.ts'),
    syntax.typescript
  )
  plan.add(owner, packagePath(owner, 'go/syntax.go'), syntax.go)
  plan.add(
    owner,
    kotlinSource(owner, `plugins/${group}/Syntax.kt`),
    syntax.kotlin
  )

  return plan
}

export async function planPluginContracts(owner: ContractPackage) {
  const plan = new OutputManifest()

  for (const [group, metadata] of Object.entries(nodeGroups)) {
    if (metadata.owner === owner) {
      plan.merge(await generateContractGroup(owner, group))
    }
  }

  return plan
}
