import type { PayloadLayout } from './binary.ts'
import type { DocumentFormat } from './frame.ts'
import {
  type OperationSchema,
  type ResolvedSchema,
  fieldPresence
} from './ir.ts'
import {
  type Operation,
  type ParserManifest,
  validateOperationSchemas
} from './operations.ts'
import { type Shape, expandSchema } from './schema.ts'

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry)])
    )
  }

  return value
}

const ordered = (values: unknown[]) =>
  values.map(canonical).sort((a, b) => {
    const left = JSON.stringify(a),
      right = JSON.stringify(b)

    return left < right ? -1 : left > right ? 1 : 0
  })

/** Type names and documentation describe generated APIs, not their wire values. */
function wireShape(value: Shape): unknown {
  const { name: _name, ...contract } = value

  switch (contract.kind) {
    case 'integer':
      return { kind: contract.kind, min: contract.min, max: contract.max }
    case 'nullable':
      return { kind: contract.kind, inner: wireShape(contract.inner) }
    case 'array':
      return { ...contract, items: wireShape(contract.items) }
    case 'object':
      return {
        kind: contract.kind,
        fields: ordered(
          contract.fields.map(field => {
            const presence = fieldPresence(field)
            return {
              name: field.name,
              required: presence.kind === 'required',
              ...(presence.kind === 'defaulted'
                ? { default: presence.value }
                : {}),
              shape: wireShape(field.shape)
            }
          })
        )
      }
    case 'union':
      return {
        kind: contract.kind,
        variants: ordered(
          contract.variants.map(variant => wireShape(variant.object))
        )
      }
    case 'enum':
      return { ...contract, values: [...contract.values].sort() }
    default:
      return contract
  }
}

const wireSchema = (schema: ResolvedSchema) => wireShape(expandSchema(schema))

interface IdentityContract {
  documentFormat: DocumentFormat
  payloadLayout: PayloadLayout
  sourceText?: { kind: string; field: string }
  abi: {
    error?: ResolvedSchema
    operations?: Record<string, Partial<Operation>>
    [key: string]: unknown
  }

  nodes: Record<string, { schema: ResolvedSchema; structure?: unknown }>
  processing?: Record<string, OperationSchema>
  processingLimits?: Readonly<Record<string, number>>
  grammarCatalog?: { value: Record<string, unknown> }
  limits?: unknown
}

export function parserProtocolId(
  manifest: Omit<ParserManifest, 'grammarCatalog'>
) {
  return semanticContractId({
    documentFormat: manifest.documentFormat,
    payloadLayout: [],
    abi: manifest.abi,
    nodes: {},
    processing: manifest.schemas
  })
}

function wireOperations(
  operations: Record<string, Partial<Operation>>,
  processing: Record<string, OperationSchema>
) {
  const operationSchema = (name: string | undefined) => {
    if (name === undefined) return undefined

    const schema = processing[name]
    if (!schema) throw new Error('Missing operation schema: ' + name)

    return wireSchema(schema)
  }

  return Object.fromEntries(
    Object.entries(operations).map(([name, operation]) => {
      const {
        requestSchema,
        responseSchema,
        native: _native,
        projections,
        ...descriptor
      } = operation

      return [
        name,
        {
          ...descriptor,
          requestSchema: operationSchema(requestSchema),
          responseSchema: operationSchema(responseSchema),
          projections:
            projections &&
            Object.fromEntries(
              Object.entries(projections).map(([kind, schema]) => [
                kind,
                {
                  options: operationSchema(schema.options),
                  result: operationSchema(schema.result)
                }
              ])
            )
        }
      ]
    })
  )
}

/** Hash only validated wire semantics; provenance and bytes have separate identities. */
export function semanticContractId(manifest: IdentityContract) {
  const processing = manifest.processing ?? {}

  validateOperationSchemas(manifest.abi.operations ?? {}, processing)

  const contract = {
    documentFormat: manifest.documentFormat,
    payloadLayout: manifest.payloadLayout,
    sourceText: manifest.sourceText,
    abi: {
      ...manifest.abi,
      ...(manifest.abi.error ? { error: wireSchema(manifest.abi.error) } : {}),
      operations:
        manifest.abi.operations &&
        wireOperations(manifest.abi.operations, processing)
    },
    nodes: Object.fromEntries(
      Object.entries(manifest.nodes).map(([kind, node]) => [
        kind,
        { schema: wireSchema(node.schema), structure: node.structure }
      ])
    ),
    grammarCatalog: manifest.grammarCatalog?.value,
    processingLimits: manifest.processingLimits,
    limits: manifest.limits
  }

  return new Bun.CryptoHasher('sha256')
    .update(JSON.stringify(canonical(contract)))
    .digest('hex')
}
