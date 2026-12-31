import path from 'node:path'

import { readManifest } from '../../../../tools/contracts/io/io.ts'
import { semanticContractId } from '../../../../tools/contracts/model/identity.ts'
import { parseArtifactManifest } from '../../../../tools/contracts/model/manifest.ts'
import { cargo } from '../../../../tools/workspace/infrastructure/cargo.ts'
import { cargoTargetDirectory } from '../../../../tools/workspace/paths.ts'

export const nodeContractsDirectory = () =>
  path.join(cargoTargetDirectory(), 'node-contracts')

export async function exportNodeContracts() {
  const contracts = nodeContractsDirectory()

  await cargo('run', [
    '--release',
    '-p',
    'traq-markdown-wasm',
    '--no-default-features',
    '--features',
    'contracts',
    '--bin',
    'export-node-contracts',
    '--',
    contracts
  ])

  const file = path.join(contracts, 'contracts.json')
  const manifest = await readManifest(contracts, parseArtifactManifest)
  manifest.contractId = semanticContractId(manifest)
  await Bun.write(file, JSON.stringify(manifest, null, 2) + '\n')
  return contracts
}
