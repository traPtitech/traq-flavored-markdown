import os from 'node:os'
import path from 'node:path'

import type { PayloadLayout } from '../../../../tools/contracts/model/binary.ts'
import {
  type ArtifactMetadata,
  parseArtifactMetadata
} from '../../../../tools/contracts/model/manifest.ts'
import { runtimeTraqRoot } from '../../../../tools/workspace/paths.ts'
import { processingExtensionName } from './processing-contract.ts'

export function assertNoHostPaths(bytes: Uint8Array, home = os.homedir()) {
  const binary = new TextDecoder().decode(bytes)
  if (
    [home, home.replaceAll('\\', '/')].some(prefix =>
      binary.includes(prefix)
    ) ||
    /[A-Za-z]:[\\/]Users[\\/]/i.test(binary)
  ) {
    throw new Error('Wasm contains an absolute host home path')
  }
}

type WasmAbi = {
  exports: Record<string, { params: readonly unknown[] }>
  processingId: string
  payloadLayout?: PayloadLayout
}

async function bundledAbi(): Promise<WasmAbi> {
  const { abiExports: parserExports } =
    await import('../../../sdk/typescript/src/generated/abi.ts')
  const { processingExtension } =
    await import('../typescript/src/generated/abi.ts')
  return {
    exports: { ...parserExports, ...processingExtension.exports },
    processingId: processingExtension.id
  }
}

export async function readWasmMetadata(
  bytes: Uint8Array,
  abi?: WasmAbi
): Promise<ArtifactMetadata> {
  return (await inspectWasm(bytes, abi)).metadata
}

async function inspectWasm(bytes: Uint8Array, abi?: WasmAbi) {
  const { exports: abiExports, processingId } = abi ?? (await bundledAbi())

  const requiredExports = {
    memory: 'memory',
    ...Object.fromEntries(
      Object.keys(abiExports).map(name => [name, 'function'])
    )
  }

  const module = await WebAssembly.compile(new Uint8Array(bytes).buffer)

  const exports = new Map(
    WebAssembly.Module.exports(module).map(item => [item.name, item.kind])
  )

  for (const [name, kind] of Object.entries(requiredExports)) {
    if (exports.get(name) !== kind) {
      throw new Error(`Wasm is missing the ${name} ${kind} export`)
    }
  }

  const wasm = (await WebAssembly.instantiate(module, {})).exports

  for (const [name, signature] of Object.entries(abiExports)) {
    const exported = wasm[name]

    if (
      typeof exported !== 'function' ||
      exported.length !== signature.params.length
    ) {
      throw new Error(`Wasm ${name} parameter signature does not match the ABI`)
    }
  }

  const { contract_ptr, contract_len, memory } = wasm

  if (
    typeof contract_ptr !== 'function' ||
    typeof contract_len !== 'function' ||
    !(memory instanceof WebAssembly.Memory)
  ) {
    throw new Error('Missing Wasm contract exports')
  }

  const pointer: unknown = contract_ptr()
  const length: unknown = contract_len()

  if (
    typeof pointer !== 'number' ||
    typeof length !== 'number' ||
    !Number.isSafeInteger(pointer) ||
    !Number.isSafeInteger(length) ||
    pointer < 0 ||
    length < 1 ||
    length > 65_536 ||
    pointer + length > memory.buffer.byteLength
  ) {
    throw new Error('Invalid Wasm contract range')
  }

  const raw = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(
      new Uint8Array(memory.buffer, pointer, length)
    )
  )
  const metadata = parseArtifactMetadata(raw)
  const layout: unknown = raw.layout

  if (
    !Array.isArray(layout) ||
    (abi?.payloadLayout && !Bun.deepEquals(layout, abi.payloadLayout))
  ) {
    throw new Error(
      'Wasm payload layout does not match the exported node contracts'
    )
  }

  if (metadata.extensions?.[processingExtensionName] !== processingId) {
    throw new Error(
      'Wasm processing extension does not match its generated bindings'
    )
  }

  return { metadata, layout }
}

/** Check source identity and ABI without requiring host-specific Wasm bytes to match. */
export async function assertBundledWasmMatches(
  built: Uint8Array,
  bundled: Uint8Array,
  abi?: WasmAbi
) {
  const [current, committed] = await Promise.all([
    inspectWasm(built, abi),
    inspectWasm(bundled, abi)
  ])

  if (!Bun.deepEquals(current, committed)) {
    throw new Error(
      'Bundled Go Wasm contract is out of date; run bun run generate'
    )
  }
}

const compress = async (
  format: CompressionFormat,
  bytes: Uint8Array<ArrayBuffer>
) =>
  (
    await new Response(
      new Blob([bytes.buffer])
        .stream()
        .pipeThrough(new CompressionStream(format))
    ).arrayBuffer()
  ).byteLength

export async function writeWasmContract() {
  const bytes = await Bun.file(
    path.join(runtimeTraqRoot, 'dist', 'parser.wasm')
  ).bytes()

  const metadata = await readWasmMetadata(bytes)

  const contract = {
    ...metadata,
    sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    gzipBytes: await compress('gzip', bytes),
    brotliBytes: await compress('brotli' as CompressionFormat, bytes)
  }

  await Bun.write(
    path.join(runtimeTraqRoot, 'dist', 'contract.json'),
    JSON.stringify(contract, null, 2) + '\n'
  )

  console.log(
    `Wasm contract ${contract.contractId}: ${contract.bytes} bytes, SHA-256 ${contract.sha256}`
  )
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) await writeWasmContract()
