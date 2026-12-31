import path from 'node:path'

import { cargo } from '../../../../tools/workspace/infrastructure/cargo.ts'
import {
  cargoTargetDirectory,
  runtimeTraqRoot
} from '../../../../tools/workspace/paths.ts'

export async function exportNativeAbi() {
  const directory = path.join(cargoTargetDirectory(), 'traq-native-abi')
  const source = path.join(runtimeTraqRoot, 'crates/c-api/src/lib.rs')

  await cargo('run', [
    '-p',
    'markdown-runtime-abi-c',
    '--features',
    'header',
    '--bin',
    'export-native-abi',
    '--',
    source,
    directory
  ])

  const [declarations, header] = await Promise.all([
    Bun.file(path.join(directory, 'declarations.h')).text(),
    Bun.file(path.join(directory, 'header.h')).text()
  ])

  const marker = '@TFM_ABI_ID@'
  if (!header.includes(marker)) {
    throw new Error('Missing C ABI ID in the header')
  }

  const id = new Bun.CryptoHasher('sha256').update(declarations).digest('hex')
  return { id, header: header.replace(marker, id) }
}
