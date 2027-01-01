import os from 'node:os'

import type { PayloadLayout } from '../../../../../tools/contracts/model/binary.ts'
import { parseArtifactMetadata } from '../../../../../tools/contracts/model/manifest.ts'
import { processingExtensionName } from '../processing-contract.ts'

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

export type WasmAbi = {
  exports: Record<
    string,
    { params: readonly string[]; results: readonly string[] }
  >
  processingId: string
  payloadLayout?: PayloadLayout
}

export async function inspectWasm(bytes: Uint8Array, abi: WasmAbi) {
  assertNoHostPaths(bytes)
  const { exports: abiExports, processingId } = abi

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
    (abi.payloadLayout && !Bun.deepEquals(layout, abi.payloadLayout))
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

export type WasmContract = Awaited<ReturnType<typeof inspectWasm>>

/** Compiler-specific custom sections can change the bytes without changing the contract. */
export function assertBundledWasmMatches(
  current: WasmContract,
  committed: WasmContract
) {
  if (!Bun.deepEquals(current, committed)) {
    throw new Error(
      'Bundled Go Wasm contract is out of date; run bun run generate'
    )
  }
}
