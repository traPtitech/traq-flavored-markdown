import { type PayloadLayout, parsePayloadLayout } from './binary.ts'
import { type DocumentFormat, parseDocumentFormat } from './frame.ts'
import {
  entries,
  integer,
  invalid,
  positive,
  record,
  string,
  strings
} from './input.ts'
import type { OperationSchema, ResolvedSchema } from './ir.ts'
import { type NodeManifest, parseNodeManifest } from './nodes.ts'
import { type Abi, parseProtocol } from './operations.ts'
import { parseSchema } from './read-schema.ts'

export { parseNodeManifest, parsePluginManifest } from './nodes.ts'
export {
  type Operation,
  type OperationRole,
  type ParserManifest,
  parseOperationRole,
  parseParserManifest,
  selectOperationSchemas,
  validateOperationSchemas
} from './operations.ts'

export const wasmPageBytes = 65_536

export type DocumentLimits = {
  sourceBytes: number
  payloadBytes: number
  nodes: number
  depth: number
}

type WireLimits = {
  inputBytes: number
  outputBytes: number
  document: DocumentLimits
}

type WasmLimits = WireLimits & { memoryBytes: number }

type Provenance = { sourceFingerprint: string }
export type ArtifactMetadata = {
  contractId: string
  sourceText?: { kind: string; field: string }
  protocolId?: string
  extensions?: Record<string, string>
  catalog?: Record<string, unknown>
  provenance: Provenance
  limits: WasmLimits
}

export type ArtifactManifest = ArtifactMetadata &
  NodeManifest & {
    documentFormat: DocumentFormat
    payloadLayout: PayloadLayout
    abi: Abi
    processingOperations: string[]
    processingLimits: Record<string, number>
    processing: Record<string, OperationSchema>
    grammarCatalog?: { schema: ResolvedSchema; value: Record<string, unknown> }
  }

function parseWasmLimits(value: unknown): WasmLimits {
  const limits = record(value, '$.limits')
  const memoryBytes = positive(limits.memoryBytes, '$.limits.memoryBytes')
  if (memoryBytes % wasmPageBytes !== 0) invalid('$.limits.memoryBytes')

  return {
    inputBytes: positive(limits.inputBytes, '$.limits.inputBytes'),
    outputBytes: positive(limits.outputBytes, '$.limits.outputBytes'),
    memoryBytes,
    document: parseDocumentLimits(limits.document, '$.limits.document')
  }
}

export function parseArtifactMetadata(value: unknown): ArtifactMetadata {
  const input = record(value, '$')
  const provenance = record(input.provenance, '$.provenance')
  const sourceText =
    input.sourceText === undefined
      ? undefined
      : record(input.sourceText, '$.sourceText')

  return {
    contractId: string(input.contractId, '$.contractId'),
    ...(sourceText && {
      sourceText: {
        kind: string(sourceText.kind, '$.sourceText.kind'),
        field: string(sourceText.field, '$.sourceText.field')
      }
    }),
    ...(input.protocolId !== undefined
      ? { protocolId: string(input.protocolId, '$.protocolId') }
      : {}),
    ...(input.extensions !== undefined
      ? { extensions: entries(input.extensions, '$.extensions', string) }
      : {}),
    ...(input.catalog !== undefined
      ? { catalog: record(input.catalog, '$.catalog') }
      : {}),
    provenance: {
      sourceFingerprint: string(
        provenance.sourceFingerprint,
        '$.provenance.sourceFingerprint'
      )
    },
    limits: parseWasmLimits(input.limits)
  }
}

export function parseArtifactManifest(value: unknown): ArtifactManifest {
  const input = record(value, '$')
  const metadata = parseArtifactMetadata(input)
  const { documentFormat, abi, schemas } = parseProtocol(input, 'processing')
  const processingOperations = strings(
    input.processingOperations,
    '$.processingOperations'
  )
  const seen = new Set<string>()

  for (const name of processingOperations) {
    if (!Object.hasOwn(abi.operations, name) || seen.has(name)) {
      invalid('$.processingOperations')
    }

    seen.add(name)
  }

  const catalog =
    input.grammarCatalog === undefined
      ? undefined
      : record(input.grammarCatalog, '$.grammarCatalog')

  const { nodes } = parseNodeManifest(input)

  return {
    ...metadata,
    nodes,
    payloadLayout: parsePayloadLayout(
      input.payloadLayout,
      nodes,
      documentFormat
    ),
    documentFormat,
    ...(catalog && {
      grammarCatalog: {
        schema: parseSchema(catalog.schema, '$.grammarCatalog.schema'),
        value: record(catalog.value, '$.grammarCatalog.value')
      }
    }),
    abi,
    processingOperations,
    processingLimits: entries(
      input.processingLimits,
      '$.processingLimits',
      (value, path) => {
        const limit = integer(value, path)
        if (limit > 0xffffffff) invalid(path)
        return limit
      }
    ),
    processing: schemas
  }
}

function parseDocumentLimits(
  value: unknown,
  path = '$.limits'
): DocumentLimits {
  const input = record(value, path)

  return {
    sourceBytes: positive(input.sourceBytes, path + '.sourceBytes'),
    payloadBytes: positive(input.payloadBytes, path + '.payloadBytes'),
    nodes: positive(input.nodes, path + '.nodes'),
    depth: positive(input.depth, path + '.depth')
  }
}

export function parseCoreManifest(value: unknown) {
  const input = record(value, '$')

  return {
    documentFormat: parseDocumentFormat(input.documentFormat),
    limits: parseDocumentLimits(input.limits)
  }
}
