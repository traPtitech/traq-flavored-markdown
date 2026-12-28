import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { runtimeTraqRoot } from '../../../../tools/workspace/paths.ts'
import { assertNoHostPaths, buildWasm } from './node-contracts.ts'
import { assertBundledWasmMatches } from './wasm-contract.ts'

const bundledWasm = path.join(runtimeTraqRoot, 'go', 'parser.wasm')

export async function generateBundledWasm(contracts: string) {
  const { bytes } = await buildWasm(contracts)
  const current = Bun.file(bundledWasm)
  if (
    (await current.exists()) &&
    Bun.deepEquals(await current.bytes(), bytes)
  ) {
    return
  }

  await Bun.write(bundledWasm, bytes)
}

export async function buildTraqWasm(
  contracts: string,
  checkGenerated: boolean
) {
  const dist = path.join(runtimeTraqRoot, 'dist')
  const { bytes, abi } = await buildWasm(contracts)

  if (checkGenerated) {
    const committed = Bun.file(bundledWasm)
    if (!(await committed.exists())) {
      throw new Error('Bundled Go Wasm is missing; run bun run generate')
    }

    const bundled = await committed.bytes()
    assertNoHostPaths(bundled)
    await assertBundledWasmMatches(bytes, bundled, abi)
  }

  await mkdir(dist, { recursive: true })
  await Bun.write(path.join(dist, 'parser.wasm'), bytes)
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) {
  const { buildWorkspace } =
    await import('../../../../tools/workspace/build/workspace.ts')

  await buildWorkspace({ packages: ['runtime-traq'] })
}
