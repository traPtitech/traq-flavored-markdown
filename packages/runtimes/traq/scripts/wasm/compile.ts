import os from 'node:os'
import path from 'node:path'

import { isRecord } from '../../../../../tools/infrastructure/json.ts'
import { cargo } from '../../../../../tools/workspace/infrastructure/cargo.ts'
import {
  cargoTargetDirectory,
  repositoryRoot
} from '../../../../../tools/workspace/paths.ts'

const target = 'wasm32-unknown-unknown'

export function wasmRustFlags(config: unknown, env: NodeJS.ProcessEnv) {
  const shadowedFlags = [
    'RUSTFLAGS',
    'CARGO_BUILD_RUSTFLAGS',
    'CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS'
  ].filter(name => env[name])
  if (shadowedFlags.length > 0) {
    throw new Error(
      `Wasm build cannot preserve ${shadowedFlags.join(', ')} alongside path remapping; use CARGO_ENCODED_RUSTFLAGS instead`
    )
  }

  const targets = isRecord(config) ? config.target : undefined
  const wasm = isRecord(targets) ? targets[target] : undefined
  const targetFlags = (isRecord(wasm) ? wasm.rustflags : undefined) ?? []
  if (
    !Array.isArray(targetFlags) ||
    !targetFlags.every(flag => typeof flag === 'string')
  ) {
    throw new Error('Missing Wasm linker flags in .cargo/config.toml')
  }

  // Rust embeds file!() paths in panic locations. Remap both separator forms:
  // rustc treats each --remap-path-prefix as a literal string replacement.
  const home = os.homedir()

  const roots = [
    [home, '/home'],
    [path.resolve(env.CARGO_HOME ?? path.join(home, '.cargo')), '/cargo'],
    [path.resolve(env.RUSTUP_HOME ?? path.join(home, '.rustup')), '/rustup'],
    [repositoryRoot, '/workspace']
  ] as const

  const remaps = roots.flatMap(([source, destination]) =>
    [...new Set([source, source.replaceAll('\\', '/')])].map(
      prefix => `--remap-path-prefix=${prefix}=${destination}`
    )
  )

  // Preserve user target flags alongside remapping. The Wasm crate sets its memory limit.
  return [
    ...targetFlags,
    ...(env.CARGO_ENCODED_RUSTFLAGS
      ? env.CARGO_ENCODED_RUSTFLAGS.split('\x1f')
      : []),
    ...remaps
  ].join('\x1f')
}

type WasmIds = { contractId: string; protocolId: string; processingId: string }

export async function compileWasm({
  contractId,
  protocolId,
  processingId
}: WasmIds) {
  const configFile = Bun.file(
    path.join(repositoryRoot, '.cargo', 'config.toml')
  )
  const config: unknown = (await configFile.exists())
    ? Bun.TOML.parse(await configFile.text())
    : {}

  await cargo(
    'build',
    ['--release', '--target', target, '-p', 'traq-markdown-wasm'],
    {
      CARGO_ENCODED_RUSTFLAGS: wasmRustFlags(config, Bun.env),
      MARKDOWN_CONTRACT_ID: contractId,
      MARKDOWN_PROTOCOL_ID: protocolId,
      MARKDOWN_PROCESSING_ID: processingId
    }
  )

  const wasm = path.join(
    cargoTargetDirectory(),
    target,
    'release',
    'traq_markdown_wasm.wasm'
  )

  return Bun.file(wasm).bytes()
}
