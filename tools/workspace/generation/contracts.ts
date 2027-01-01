import path from 'node:path'

import { goFrame } from '../../contracts/emitters/frame.ts'
import { goNodes } from '../../contracts/emitters/go/nodes.ts'
import { kotlinNodes } from '../../contracts/emitters/kotlin/contracts.ts'
import {
  goLimits,
  kotlinLimits,
  tsLimits
} from '../../contracts/emitters/limits.ts'
import { pluginSyntax } from '../../contracts/emitters/syntax.ts'
import { typescriptNodes } from '../../contracts/emitters/typescript/nodes.ts'
import { readManifest } from '../../contracts/io/io.ts'
import {
  parseCoreManifest,
  parsePluginManifest
} from '../../contracts/model/manifest.ts'
import { nodeModule } from '../../contracts/model/nodes.ts'
import { type PluginOwner, owners } from '../descriptor.ts'
import { cargo } from '../infrastructure/cargo.ts'
import { cargoTargetDirectory, kotlinSource } from '../paths.ts'
import { OutputManifest } from './output-manifest.ts'

export async function planCoreContracts() {
  const input = path.join(cargoTargetDirectory(), 'core-contracts')

  await cargo('run', [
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
  plan.addPackageFile(
    'core',
    'typescript/src/generated/limits.ts',
    tsLimits(limits)
  )

  plan.addPackageFile('core', 'go/ast/generated_limits.go', goLimits(limits))

  plan.addPackageFile(
    'core',
    'go/contract/generated_frame.go',
    goFrame(documentFormat)
  )

  return plan
}

export async function planPluginContracts(owner: PluginOwner) {
  const group = owners[owner].nodeGroup
  const input = path.join(cargoTargetDirectory(), 'typescript-contracts', group)

  await cargo('run', [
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

  const module = nodeModule(manifest.nodes)
  const plan = new OutputManifest()

  plan.add(
    owner,
    kotlinSource(owner, `plugins/${group}/GeneratedNodes.kt`),
    kotlinNodes('plugins.' + group, module)
  )

  plan.addPackageFile(owner, 'go/generated_nodes.go', goNodes(module, group))

  plan.addPackageFile(
    owner,
    'typescript/src/generated/nodes.ts',
    typescriptNodes(module)
  )

  const syntax = pluginSyntax(manifest.syntax)

  plan.addPackageFile(owner, 'typescript/src/syntax.ts', syntax.typescript)
  plan.addPackageFile(owner, 'go/syntax.go', syntax.go)

  plan.add(
    owner,
    kotlinSource(owner, `plugins/${group}/Syntax.kt`),
    syntax.kotlin
  )

  return plan
}
