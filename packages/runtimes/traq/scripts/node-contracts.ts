import os from 'node:os'
import path from 'node:path'

import { $ } from 'bun'

import { readManifest } from '../../../../tools/contracts/io/io.ts'
import {
  parseArtifactManifest,
  parseParserManifest,
  selectOperationSchemas
} from '../../../../tools/contracts/model/manifest.ts'
import { isRecord } from '../../../../tools/workspace/infrastructure/json.ts'
import {
  cargoTargetDirectory,
  repositoryRoot
} from '../../../../tools/workspace/paths.ts'
import {
  extensionProtocol,
  parserProtocolId,
  semanticContractId
} from '../../../sdk/scripts/contract-identity.ts'
import { parserContractDirectory } from '../../../sdk/scripts/parser-contract.ts'
import {
  readProjectionContract,
  validateProjectionRoles
} from '../../../sdk/scripts/projection-contract.ts'

export const nodeContractsDirectory = () =>
  path.join(cargoTargetDirectory(), 'node-contracts')

const cargo = (extraEnv: Record<string, string> = {}) =>
  $.cwd(repositoryRoot).env({
    ...Bun.env,
    CARGO_TARGET_DIR: cargoTargetDirectory(),
    ...extraEnv
  })

async function wasmRustFlags() {
  const shadowedFlags = [
    'RUSTFLAGS',
    'CARGO_BUILD_RUSTFLAGS',
    'CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS'
  ].filter(name => Bun.env[name])
  if (shadowedFlags.length > 0) {
    throw new Error(
      `Wasm build cannot preserve ${shadowedFlags.join(', ')} alongside path remapping; use CARGO_ENCODED_RUSTFLAGS instead`
    )
  }

  const configFile = Bun.file(
    path.join(repositoryRoot, '.cargo', 'config.toml')
  )

  const config: unknown = (await configFile.exists())
    ? Bun.TOML.parse(await configFile.text())
    : {}
  const targets = isRecord(config) ? config.target : undefined
  const wasm = isRecord(targets) ? targets['wasm32-unknown-unknown'] : undefined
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
    [path.resolve(Bun.env.CARGO_HOME ?? path.join(home, '.cargo')), '/cargo'],
    [
      path.resolve(Bun.env.RUSTUP_HOME ?? path.join(home, '.rustup')),
      '/rustup'
    ],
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
    ...(Bun.env.CARGO_ENCODED_RUSTFLAGS
      ? Bun.env.CARGO_ENCODED_RUSTFLAGS.split('\x1f')
      : []),
    ...remaps
  ].join('\x1f')
}

export function assertNoHostPaths(bytes: Uint8Array) {
  const binary = new TextDecoder('latin1').decode(bytes)
  const home = os.homedir()
  if (
    [home, home.replaceAll('\\', '/')].some(prefix =>
      binary.includes(prefix)
    ) ||
    /[A-Za-z]:[\\/]Users[\\/]/i.test(binary)
  ) {
    throw new Error('Wasm contains an absolute host home path')
  }
}

export async function buildWasm(contracts: string) {
  const [manifest, parser, projection] = await Promise.all([
    readManifest(contracts, parseArtifactManifest),
    readManifest(parserContractDirectory(), parseParserManifest),
    readProjectionContract(parserContractDirectory())
  ])
  if (manifest.contractId !== semanticContractId(manifest)) {
    throw new Error('Export current node contracts before building Wasm')
  }

  const protocolId = parserProtocolId(parser)
  const operations = selectEntries(
    manifest.abi.operations,
    parser.abi.operations
  )
  const runtimeParser = {
    documentFormat: manifest.documentFormat,
    abi: {
      ...manifest.abi,
      operations,
      exports: selectEntries(manifest.abi.exports, parser.abi.exports)
    },
    schemas: selectOperationSchemas(operations, manifest.processing)
  }
  if (
    protocolId !== parserProtocolId(runtimeParser) ||
    !Bun.deepEquals(parser.grammarCatalog, manifest.grammarCatalog?.schema)
  ) {
    throw new Error(
      'Runtime parser contract differs from the SDK parser contract'
    )
  }

  validateProjectionRoles(manifest, projection.roles)

  const { id: processingId } = extensionProtocol(
    manifest,
    new Set(manifest.processingOperations)
  )
  await cargo({
    CARGO_ENCODED_RUSTFLAGS: await wasmRustFlags(),
    MARKDOWN_CONTRACT_ID: manifest.contractId,
    MARKDOWN_PROTOCOL_ID: protocolId,
    MARKDOWN_PROCESSING_ID: processingId
  })`cargo build --locked --release --target wasm32-unknown-unknown -p traq-markdown-wasm`

  const wasm = path.join(
    cargoTargetDirectory(),
    'wasm32-unknown-unknown',
    'release',
    'traq_markdown_wasm.wasm'
  )

  const bytes = await Bun.file(wasm).bytes()
  assertNoHostPaths(bytes)
  const { readWasmMetadata } = await import('./wasm-contract.ts')
  const abi = {
    exports: manifest.abi.exports,
    processingId,
    payloadLayout: manifest.payloadLayout
  }
  const metadata = await readWasmMetadata(bytes, abi)
  if (
    metadata.contractId !== manifest.contractId ||
    metadata.protocolId !== protocolId ||
    metadata.provenance.sourceFingerprint !==
      manifest.provenance?.sourceFingerprint ||
    !Bun.deepEquals(metadata.limits, manifest.limits) ||
    !Bun.deepEquals(metadata.catalog, manifest.grammarCatalog?.value) ||
    !Bun.deepEquals(metadata.sourceText, manifest.sourceText)
  ) {
    throw new Error(
      'Rust sources changed since contract export; regenerate bindings before assembling Wasm'
    )
  }

  return { bytes, abi }
}

function selectEntries<T>(
  values: Record<string, T>,
  keys: object
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(values).filter(([name]) => Object.hasOwn(keys, name))
  )
}

export async function exportNodeContracts() {
  const contracts = nodeContractsDirectory()
  await cargo()`cargo run --locked --release -p traq-markdown-wasm --no-default-features --features contracts --bin export-node-contracts -- ${contracts}`
  const file = path.join(contracts, 'contracts.json')
  const manifest = await readManifest(contracts, parseArtifactManifest)
  manifest.contractId = semanticContractId(manifest)
  await Bun.write(file, JSON.stringify(manifest, null, 2) + '\n')
  return contracts
}
