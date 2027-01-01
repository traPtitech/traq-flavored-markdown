import { type DocumentFormat, parseDocumentFormat } from './frame.ts'
import {
  boolean,
  entries,
  integer,
  invalid,
  record,
  string,
  strings
} from './input.ts'
import {
  type Direction,
  type OperationSchema,
  type ResolvedSchema
} from './ir.ts'
import { contractModule } from './module.ts'
import { parseOperationSchema, parseSchema } from './read-schema.ts'
import { inspectSchema } from './schema.ts'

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

export type Abi = {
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

export function parseProtocol(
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

type OperationUses = Readonly<
  Record<
    string,
    Pick<Operation, 'requestSchema' | 'responseSchema' | 'projections'>
  >
>

type OperationSchemas = Readonly<Record<string, OperationSchema>>

/** Protocol subsets keep just the registrations reachable from their operation signatures. */
export function resolveOperationSchemas(
  operations: OperationUses,
  schemas: OperationSchemas,
  schemaField = 'processing'
) {
  const bindings = new Set<string>()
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

  function visitSchema(
    name: string,
    direction: Direction,
    path: string,
    projectionResult = false
  ) {
    mark(name, direction, path)

    // Text projections are carried directly, but their schemas still contribute to protocol identity.
    if (!projectionResult || schemas[name]!.shape.kind !== 'string') {
      bindings.add(name)
    }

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
      visitSchema(reference.result, 'response', jobPath + '.result', true)
    }
  }

  const selected: Record<string, OperationSchema> = Object.fromEntries(
    Object.entries(schemas).flatMap(([name, schema]) => {
      const used = reached.get(name)
      if (!used) return []

      const directions = schema.directions.filter(direction =>
        used.has(direction)
      )
      return [[name, { ...schema, directions }]]
    })
  )

  return {
    schemas: selected,
    bindings: [...bindings].sort().map(name => selected[name]!)
  }
}

export function validateOperationSchemas(
  operations: OperationUses,
  schemas: OperationSchemas,
  schemaField = 'processing'
): void {
  const { schemas: selected } = resolveOperationSchemas(
    operations,
    schemas,
    schemaField
  )

  for (const [name, schema] of Object.entries(schemas)) {
    if (!Object.hasOwn(selected, name)) {
      invalid(`$.${schemaField}.${name}: unreachable operation schema`)
    }

    if (schema.directions.length !== selected[name]!.directions.length) {
      invalid(`$.${schemaField}.${name}.directions: unused direction`)
    }
  }
}
