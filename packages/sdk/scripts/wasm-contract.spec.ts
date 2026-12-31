import path from 'node:path'

import { expect, test } from 'bun:test'

import { runtimeTraqRoot } from '../../../tools/workspace/paths.ts'
import {
  assertBundledWasmMatches,
  assertNoHostPaths,
  readWasmMetadata
} from '../../runtimes/traq/scripts/wasm-contract.ts'

test('bundled Wasm does not expose a Windows user path', async () => {
  const wasm = await Bun.file(
    path.join(runtimeTraqRoot, 'go', 'parser.wasm')
  ).bytes()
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
  const wasm = await Bun.file(
    path.join(runtimeTraqRoot, 'go', 'parser.wasm')
  ).bytes()
  // A custom section changes the binary hash without changing executable code.
  const withCustomSection = new Uint8Array(wasm.length + 8)
  withCustomSection.set(wasm)
  withCustomSection.set([0, 6, 4, 104, 111, 115, 116, 1], wasm.length)

  expect(withCustomSection.length).not.toBe(wasm.length)

  await expect(
    assertBundledWasmMatches(wasm, withCustomSection)
  ).resolves.toBeUndefined()
})

test('bundled Wasm check rejects a stale contract ID', async () => {
  const wasm = await Bun.file(
    path.join(runtimeTraqRoot, 'go', 'parser.wasm')
  ).bytes()
  const contractId = (await readWasmMetadata(wasm)).contractId
  const stale = new Uint8Array(wasm)
  const index = Buffer.from(stale).indexOf(contractId)
  expect(index).toBeGreaterThanOrEqual(0)
  stale.set(new TextEncoder().encode('0'.repeat(contractId.length)), index)

  expect((await readWasmMetadata(stale)).contractId).not.toBe(contractId)

  await expect(assertBundledWasmMatches(wasm, stale)).rejects.toThrow(
    'Bundled Go Wasm contract is out of date'
  )
})

test('the bundled layout is checked even when its declared ID is unchanged', async () => {
  const wasm = await Bun.file(
    path.join(runtimeTraqRoot, 'go', 'parser.wasm')
  ).bytes()
  const stale = new Uint8Array(wasm)
  const kind = '["commonmark.blockquote",{"object":[]}]'
  const offset = Buffer.from(stale).indexOf(kind)
  expect(offset).toBeGreaterThanOrEqual(0)
  stale.set(
    new TextEncoder().encode(kind.replace('blockquote', 'Blockquote')),
    offset
  )

  expect(await readWasmMetadata(stale)).toEqual(await readWasmMetadata(wasm))
  await expect(assertBundledWasmMatches(wasm, stale)).rejects.toThrow(
    'Bundled Go Wasm contract is out of date'
  )
})
