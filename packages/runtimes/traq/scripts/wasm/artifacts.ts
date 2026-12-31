import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { runtimeTraqRoot } from '../../../../../tools/workspace/paths.ts'
import { type WasmArtifact, buildWasm } from './build.ts'
import { assertBundledWasmMatches, inspectWasm } from './inspect.ts'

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

// Source generation also builds the Go bundle before TypeScript packages exist.
export async function bindingAbi() {
  const { abiExports } =
    await import('../../../../sdk/typescript/src/generated/abi.ts')
  const { protocolId } =
    await import('../../../../sdk/typescript/src/generated/artifact.ts')
  const { processingExtension, wasmContractId } =
    await import('../../typescript/src/generated/abi.ts')

  return {
    exports: { ...abiExports, ...processingExtension.exports },
    processingId: processingExtension.id,
    protocolId,
    contractId: wasmContractId
  }
}

const compress = async (
  format: CompressionFormat,
  bytes: Uint8Array<ArrayBuffer>
) =>
  (
    await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream(format))
    ).arrayBuffer()
  ).byteLength

async function describeWasm({ bytes, contract: { metadata } }: WasmArtifact) {
  return {
    ...metadata,
    sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    gzipBytes: await compress('gzip', bytes),
    brotliBytes: await compress('brotli' as CompressionFormat, bytes)
  }
}

export async function buildTraqWasm(
  contracts: string,
  checkGenerated: boolean
) {
  const artifact = await buildWasm(contracts)
  const { bytes, abi, contract } = artifact
  const bindings = await bindingAbi()
  if (
    bindings.protocolId !== contract.metadata.protocolId ||
    bindings.contractId !== contract.metadata.contractId ||
    bindings.processingId !== abi.processingId ||
    !Bun.deepEquals(bindings.exports, abi.exports)
  ) {
    throw new Error('Wasm contract differs from the generated host bindings')
  }

  if (checkGenerated) {
    const committed = Bun.file(bundledWasm)
    if (!(await committed.exists())) {
      throw new Error('Bundled Go Wasm is missing; run bun run generate')
    }

    const bundled = await committed.bytes()
    if (!Bun.deepEquals(bytes, bundled)) {
      assertBundledWasmMatches(contract, await inspectWasm(bundled, abi))
    }
  }

  const dist = path.join(runtimeTraqRoot, 'dist')
  const description = await describeWasm(artifact)
  await mkdir(dist, { recursive: true })
  await Bun.write(path.join(dist, 'parser.wasm'), bytes)
  await Bun.write(
    path.join(dist, 'contract.json'),
    JSON.stringify(description, null, 2) + '\n'
  )

  console.log(
    `Wasm contract ${description.contractId}: ${description.bytes} bytes, SHA-256 ${description.sha256}`
  )
}
