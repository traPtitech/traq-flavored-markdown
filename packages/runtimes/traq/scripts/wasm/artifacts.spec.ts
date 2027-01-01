import path from 'node:path'

import { expect, test } from 'bun:test'

import { runtimeTraqRoot } from '../../../../../tools/workspace/paths.ts'
import { bindingAbi } from './artifacts.ts'
import {
  assertBundledWasmMatches,
  assertNoHostPaths,
  inspectWasm
} from './inspect.ts'

const abi = await bindingAbi()
const wasm = await Bun.file(
  path.join(runtimeTraqRoot, 'go', 'parser.wasm')
).bytes()
const contract = await inspectWasm(wasm, abi)

test('bundled Wasm does not expose a Windows user path', () => {
  expect(() => assertNoHostPaths(wasm)).not.toThrow()

  expect(() =>
    assertNoHostPaths(new TextEncoder().encode('C:\\Users\\someone\\.cargo'))
  ).toThrow('absolute host home path')
})

test('Wasm path checks detect UTF-8 home directories in binary data', () => {
  const home = '/home/利用者'
  const bytes = new Uint8Array([
    255,
    ...new TextEncoder().encode(home + '/project/src/lib.rs'),
    0
  ])

  expect(() => assertNoHostPaths(bytes, home)).toThrow(
    'absolute host home path'
  )
})

test('bundled Wasm check accepts different bytes with the same contract and ABI', async () => {
  // A custom section changes the binary hash without changing executable code.
  const withCustomSection = new Uint8Array(wasm.length + 8)
  withCustomSection.set(wasm)
  withCustomSection.set([0, 6, 4, 104, 111, 115, 116, 1], wasm.length)

  expect(withCustomSection.length).not.toBe(wasm.length)

  const rebuilt = await inspectWasm(withCustomSection, abi)
  expect(() => assertBundledWasmMatches(rebuilt, contract)).not.toThrow()
})

test('bundled Wasm check rejects a stale contract ID', async () => {
  const { contractId } = contract.metadata
  const stale = new Uint8Array(wasm)
  const index = Buffer.from(stale).indexOf(contractId)
  expect(index).toBeGreaterThanOrEqual(0)
  stale.set(new TextEncoder().encode('0'.repeat(contractId.length)), index)

  const other = await inspectWasm(stale, abi)
  expect(other.metadata.contractId).not.toBe(contractId)

  expect(() => assertBundledWasmMatches(contract, other)).toThrow(
    'Bundled Go Wasm contract is out of date'
  )
})

test('the bundled layout is checked even when its declared ID is unchanged', async () => {
  const stale = new Uint8Array(wasm)
  const kind = '["commonmark.blockquote",{"object":[]}]'
  const offset = Buffer.from(stale).indexOf(kind)
  expect(offset).toBeGreaterThanOrEqual(0)
  stale.set(
    new TextEncoder().encode(kind.replace('blockquote', 'Blockquote')),
    offset
  )

  const other = await inspectWasm(stale, abi)
  expect(other.metadata).toEqual(contract.metadata)
  expect(() => assertBundledWasmMatches(contract, other)).toThrow(
    'Bundled Go Wasm contract is out of date'
  )
})

test('inspection checks operation arity and processing identity', async () => {
  const exports = {
    ...abi.exports,
    contract_ptr: { params: ['i32'], results: ['i32'] }
  }

  await expect(inspectWasm(wasm, { ...abi, exports })).rejects.toThrow(
    'contract_ptr parameter signature'
  )

  await expect(
    inspectWasm(wasm, { ...abi, processingId: 'stale' })
  ).rejects.toThrow('Wasm processing extension')
})

test('distribution metadata describes the published Wasm bytes', async () => {
  const dist = path.join(runtimeTraqRoot, 'dist')
  const bytes = await Bun.file(path.join(dist, 'parser.wasm')).bytes()
  const { metadata } = await inspectWasm(bytes, abi)
  const description = await Bun.file(path.join(dist, 'contract.json')).json()

  expect(description).toMatchObject({
    ...metadata,
    protocolId: abi.protocolId,
    contractId: abi.contractId,
    bytes: bytes.byteLength,
    sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  })

  expect(description.gzipBytes).toBeGreaterThan(0)
  expect(description.brotliBytes).toBeGreaterThan(0)
})
