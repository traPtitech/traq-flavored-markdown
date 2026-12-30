import { type PayloadLayout, parsePayloadLayout } from './binary.ts'
import { type DocumentFormat, parseDocumentFormat } from './frame.ts'
import {
  boolean,
  entries,
  integer,
  invalid,
  positive,
  record,
  string,
  strings
} from './input.ts'
import {
  type Direction,
  type OperationSchema,
  type ResolvedSchema,
  contractModule
} from './ir.ts'
import { parseOperationSchema, parseSchema } from './read-schema.ts'
import { inspectSchema } from './schema.ts'
import type { NodeRole, NodeStructure } from './structure.ts'
import { parseSyntax } from './syntax.ts'

export const wasmPageBytes = 65_536

type NodeContract = {
  group: string
  schema: ResolvedSchema
  structure: NodeStructure
}

type NodeManifest = { nodes: Record<string, NodeContract> }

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
type WasmType = 'i32'

type OperationResult =
  'configuration' | 'document' | 'extraction' | 'text' | 'processing' | 'syntax'

type Signature = { params: WasmType[]; results: WasmType[] }

export type Operation = {
  export: string
  input: 'text' | 'json' | 'document'
  params: WasmType[]
  requestSchema?: string
  responseSchema?: string
  native?: boolean
  projections?: Record<string, { options?: string; result: string }>
} & (
  | { result: 'configuration'; configuration: true }
  | { result: Exclude<OperationResult, 'configuration'>; configuration: false }
)

type Abi = {
  parseModes: { document: number; inline: number }
  operations: Record<string, Operation>
  exports: Record<string, Signature>
  error: ResolvedSchema
}

export type ParserManifest = {
  documentFormat: DocumentFormat
  abi: Abi
  schemas: Record<string, OperationSchema>
  grammarCatalog: ResolvedSchema
}

type ProtocolManifest = Pick<
  ParserManifest,
  'documentFormat' | 'abi' | 'schemas'
>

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

function wasmTypes(value: unknown, path: string): WasmType[] {
  return strings(value, path).map((type, index) => {
    if (type !== 'i32') invalid(`${path}[${index}]`)
    return type
  })
}

function operationResult(value: unknown, path: string): OperationResult {
  if (
    value !== 'configuration' &&
    value !== 'document' &&
    value !== 'extraction' &&
    value !== 'text' &&
    value !== 'processing' &&
    value !== 'syntax'
  ) {
    invalid(path)
  }

  return value
}

export type OperationRole = Pick<Operation, 'input' | 'params' | 'result'>

export function parseOperationRole(
  value: unknown,
  path: string
): OperationRole {
  const operation = record(value, path)

  if (
    operation.input !== 'text' &&
    operation.input !== 'json' &&
    operation.input !== 'document'
  ) {
    invalid(path + '.input')
  }

  return {
    input: operation.input,
    params: wasmTypes(operation.params, path + '.params'),
    result: operationResult(operation.result, path + '.result')
  }
}

const nodeRoles = ['block', 'inline', 'structural', 'opaque'] as const

function role(value: unknown, path: string): NodeRole {
  return nodeRoles.find(role => role === value) ?? invalid(path)
}

function structure(value: unknown, path: string): NodeStructure {
  const input = record(value, path),
    children = record(input.children, path + '.children')

  const kind = children.kind
  let result: NodeStructure['children']

  switch (kind) {
    case 'leaf':
    case 'any':
      result = { kind }
      break

    case 'roles':
      result = {
        kind,
        roles: strings(children.roles, path).map(value => role(value, path)),
        nonempty: boolean(children.nonempty, path)
      }

      break

    case 'types':
      result = {
        kind,
        types: strings(children.types, path),
        nonempty: boolean(children.nonempty, path)
      }

      break

    case 'sequence':
      result = {
        kind,
        prefix: strings(children.prefix, path + '.prefix'),
        rest: string(children.rest, path + '.rest'),
        ...(children.arityField === undefined
          ? {}
          : { arityField: string(children.arityField, path + '.arityField') })
      }

      break

    default:
      invalid(path + '.children.kind')
  }

  const placement = { role: role(input.role, path + '.role'), children: result }
  if (input.parents === undefined) return placement

  const parents = strings(input.parents, path + '.parents')

  if (
    !parents.length ||
    parents.some(parent => !parent) ||
    new Set(parents).size !== parents.length
  ) {
    invalid(path + '.parents')
  }

  return { ...placement, parents: parents.sort() }
}

export function parsePluginManifest(value: unknown, group: string) {
  const input = record(value, '$')

  return {
    ...parseNodeManifest(input),
    syntax: parseSyntax(input.syntax, group)
  }
}

export function parseNodeManifest(value: unknown): NodeManifest {
  const input = record(value, '$')

  return {
    nodes: entries(input.nodes, '$.nodes', (value, path) => {
      const node = record(value, path)

      return {
        group: string(node.group, path + '.group'),
        schema: parseSchema(node.schema, path + '.schema'),
        structure: structure(node.structure, path + '.structure')
      }
    })
  }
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

function parseProtocol(
  input: Record<string, unknown>,
  schemaField: 'processing' | 'schemas'
): ProtocolManifest {
  const abi = record(input.abi, '$.abi')
  const modes = record(abi.parseModes, '$.abi.parseModes')
  const document = integer(modes.document, '$.abi.parseModes.document')
  const inline = integer(modes.inline, '$.abi.parseModes.inline')

  if (document === inline || Math.max(document, inline) > 0xffffffff) {
    invalid('$.abi.parseModes')
  }

  const result: ProtocolManifest = {
    documentFormat: parseDocumentFormat(input.documentFormat),
    abi: {
      parseModes: { document, inline },
      error: parseSchema(abi.error, '$.abi.error'),
      operations: entries(abi.operations, '$.abi.operations', (value, path) => {
        const operation = record(value, path)

        const { input, params, result } = parseOperationRole(operation, path)
        const configuration = boolean(
          operation.configuration,
          path + '.configuration'
        )

        if (configuration !== (result === 'configuration')) {
          invalid(path + '.configuration')
        }

        return {
          ...(operation.native === undefined
            ? {}
            : { native: boolean(operation.native, path + '.native') }),
          export: string(operation.export, path + '.export'),
          input,
          params,
          ...(result === 'configuration'
            ? { result, configuration: true as const }
            : { result, configuration: false as const }),
          ...(operation.requestSchema === undefined
            ? {}
            : {
                requestSchema: string(
                  operation.requestSchema,
                  path + '.requestSchema'
                )
              }),
          ...(operation.responseSchema === undefined
            ? {}
            : {
                responseSchema: string(
                  operation.responseSchema,
                  path + '.responseSchema'
                )
              }),
          ...(operation.projections === undefined
            ? {}
            : {
                projections: entries(
                  operation.projections,
                  path + '.projections',
                  (value, path) => {
                    const job = record(value, path)
                    return {
                      result: string(job.result, path + '.result'),
                      ...(job.options === undefined
                        ? {}
                        : { options: string(job.options, path + '.options') })
                    }
                  }
                )
              })
        }
      }),
      exports: entries(abi.exports, '$.abi.exports', (value, path) => {
        const signature = record(value, path)

        return {
          params: wasmTypes(signature.params, path + '.params'),
          results: wasmTypes(signature.results, path + '.results')
        }
      })
    },
    schemas: entries(
      input[schemaField],
      '$.' + schemaField,
      parseOperationSchema
    )
  }

  for (const [name, operation] of Object.entries(result.abi.operations)) {
    const signature = result.abi.exports[operation.export]

    if (
      !signature ||
      JSON.stringify(signature.params) !== JSON.stringify(operation.params) ||
      signature.results.length !== 1 ||
      signature.results[0] !== 'i32'
    ) {
      invalid(`$.abi.operations.${name}.export`)
    }
  }

  validateOperationSchemas(result.abi.operations, result.schemas, schemaField)

  return result
}

export function parseParserManifest(value: unknown): ParserManifest {
  const input = record(value, '$')

  return {
    ...parseProtocol(input, 'schemas'),
    grammarCatalog: parseSchema(input.grammarCatalog, '$.grammarCatalog')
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

type OperationUses = Readonly<
  Record<
    string,
    Pick<Operation, 'requestSchema' | 'responseSchema' | 'projections'>
  >
>

type OperationSchemas = Readonly<Record<string, OperationSchema>>

/** Protocol subsets keep just the registrations reachable from their operation signatures. */
export function selectOperationSchemas(
  operations: OperationUses,
  schemas: OperationSchemas,
  schemaField = 'processing'
): Record<string, OperationSchema> {
  const reached = new Map<string, Set<Direction>>()
  const references = new Map<string, string[]>()

  for (const [name, schema] of Object.entries(schemas)) {
    if (schema.name !== name) invalid(`$.${schemaField}.${name}.name`)
  }

  contractModule(Object.values(schemas))

  function mark(name: string, direction: Direction, path: string) {
    if (
      !Object.hasOwn(schemas, name) ||
      !schemas[name]!.directions.includes(direction)
    ) {
      invalid(path)
    }

    const directions = reached.get(name) ?? new Set<Direction>()
    directions.add(direction)
    reached.set(name, directions)
  }

  function visitSchema(name: string, direction: Direction, path: string) {
    mark(name, direction, path)

    let helpers = references.get(name)
    if (!helpers) {
      helpers = inspectSchema(
        schemas[name]!,
        `$.${schemaField}.${name}`
      ).referenced
      references.set(name, helpers)
    }

    for (const helper of helpers) {
      if (Object.hasOwn(schemas, helper)) {
        mark(helper, direction, `$.${schemaField}.${helper}.directions`)
      }
    }
  }

  for (const [name, operation] of Object.entries(operations)) {
    const path = `$.abi.operations.${name}`

    for (const direction of ['request', 'response'] as const) {
      const field = `${direction}Schema` as const
      const reference = operation[field]
      if (reference === undefined) continue

      visitSchema(reference, direction, `${path}.${field}`)
    }

    for (const [kind, reference] of Object.entries(
      operation.projections ?? {}
    )) {
      const jobPath = path + '.projections.' + kind
      if (reference.options !== undefined) {
        visitSchema(reference.options, 'request', jobPath + '.options')
      }
      visitSchema(reference.result, 'response', jobPath + '.result')
    }
  }

  return Object.fromEntries(
    Object.entries(schemas).flatMap(([name, schema]) => {
      const used = reached.get(name)
      if (!used) return []

      const directions = schema.directions.filter(direction =>
        used.has(direction)
      )
      return [[name, { ...schema, directions }]]
    })
  )
}

export function validateOperationSchemas(
  operations: OperationUses,
  schemas: OperationSchemas,
  schemaField = 'processing'
): void {
  const selected = selectOperationSchemas(operations, schemas, schemaField)

  for (const [name, schema] of Object.entries(schemas)) {
    if (!Object.hasOwn(selected, name)) {
      invalid(`$.${schemaField}.${name}: unreachable operation schema`)
    }

    if (schema.directions.length !== selected[name]!.directions.length) {
      invalid(`$.${schemaField}.${name}.directions: unused direction`)
    }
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
