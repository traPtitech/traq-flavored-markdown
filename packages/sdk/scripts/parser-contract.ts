import path from 'node:path'

import { cargo } from '../../../tools/workspace/infrastructure/cargo.ts'
import { cargoTargetDirectory } from '../../../tools/workspace/paths.ts'

export const parserContractDirectory = () =>
  path.join(cargoTargetDirectory(), 'parser-contract')

export async function exportParserContract(): Promise<string> {
  const directory = parserContractDirectory()

  await cargo('run', [
    '-p',
    'markdown-runtime-abi-wasm',
    '--features',
    'contracts',
    '--bin',
    'export-parser-contract',
    '--',
    directory
  ])

  return directory
}
