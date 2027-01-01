import path from 'node:path'

import { expect, test } from 'bun:test'

import { repositoryRoot } from '../../../../../tools/workspace/paths.ts'
import { wasmRustFlags } from './compile.ts'

test('Wasm compilation preserves linker flags and encoded arguments before path remapping', () => {
  const rustflags = ['-C', 'link-arg=--export-memory']
  const config = { target: { 'wasm32-unknown-unknown': { rustflags } } }
  const cargoHome = path.join(repositoryRoot, 'custom cargo')
  const flags = wasmRustFlags(config, {
    CARGO_HOME: cargoHome,
    CARGO_ENCODED_RUSTFLAGS: '--cfg\x1ffeature="custom value"'
  }).split('\x1f')

  expect(flags.slice(0, 4)).toEqual([
    ...rustflags,
    '--cfg',
    'feature="custom value"'
  ])

  expect(flags).toContain(`--remap-path-prefix=${cargoHome}=/cargo`)
  expect(flags).toContain(
    `--remap-path-prefix=${repositoryRoot.replaceAll('\\', '/')}=/workspace`
  )
})

test('Wasm compilation rejects conflicting flag sources and malformed target flags', () => {
  for (const name of [
    'RUSTFLAGS',
    'CARGO_BUILD_RUSTFLAGS',
    'CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS'
  ]) {
    expect(() => wasmRustFlags({}, { [name]: '-Copt-level=2' })).toThrow(name)
  }

  const config = {
    target: { 'wasm32-unknown-unknown': { rustflags: ['-C', false] } }
  }

  expect(() => wasmRustFlags(config, {})).toThrow('Wasm linker flags')
})
