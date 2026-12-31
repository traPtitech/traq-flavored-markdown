import { readManifest } from '../../../../../tools/contracts/io/io.ts'
import { runtimeParserProtocol } from '../../../../../tools/contracts/model/abi.ts'
import {
  parserProtocolId,
  semanticContractId
} from '../../../../../tools/contracts/model/identity.ts'
import {
  parseArtifactManifest,
  parseParserManifest
} from '../../../../../tools/contracts/model/manifest.ts'
import { parserContractDirectory } from '../../../../sdk/scripts/parser-contract.ts'
import {
  readProjectionContract,
  validateProjectionRoles
} from '../../../../sdk/scripts/projection-contract.ts'
import { processingContract } from '../processing-contract.ts'
import { compileWasm } from './compile.ts'
import { inspectWasm } from './inspect.ts'

async function resolveBuildContract(contracts: string) {
  const [manifest, parser, projection] = await Promise.all([
    readManifest(contracts, parseArtifactManifest),
    readManifest(parserContractDirectory(), parseParserManifest),
    readProjectionContract(parserContractDirectory())
  ])
  if (manifest.contractId !== semanticContractId(manifest)) {
    throw new Error('Export current node contracts before building Wasm')
  }

  const protocolId = parserProtocolId(parser)
  const runtimeParser = runtimeParserProtocol(manifest, parser.abi)

  if (
    protocolId !== parserProtocolId(runtimeParser) ||
    !Bun.deepEquals(parser.grammarCatalog, manifest.grammarCatalog?.schema)
  ) {
    throw new Error(
      'Runtime parser contract differs from the SDK parser contract'
    )
  }

  validateProjectionRoles(manifest, projection.roles)

  const processingId = processingContract(manifest).extension.id

  return { manifest, protocolId, processingId }
}

export type WasmArtifact = Awaited<ReturnType<typeof buildWasm>>

export async function buildWasm(contracts: string) {
  const { manifest, protocolId, processingId } =
    await resolveBuildContract(contracts)

  const bytes = await compileWasm({
    contractId: manifest.contractId,
    protocolId,
    processingId
  })

  const abi = {
    exports: manifest.abi.exports,
    processingId,
    payloadLayout: manifest.payloadLayout
  }
  const contract = await inspectWasm(bytes, abi)
  const { metadata } = contract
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

  return { bytes, abi, contract }
}
