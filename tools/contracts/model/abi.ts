import { semanticContractId } from './identity.ts'
import type { ArtifactManifest } from './manifest.ts'
import { type Abi, resolveOperationSchemas } from './operations.ts'

type WasmAbi = Pick<Abi, 'operations' | 'exports'>
type ProtocolSource = Pick<
  ArtifactManifest,
  'documentFormat' | 'abi' | 'processing'
> &
  Partial<Pick<ArtifactManifest, 'processingLimits'>>

function selectEntries<T>(
  values: Record<string, T>,
  names: ReadonlySet<string>,
  kind: string
) {
  for (const name of names) {
    if (!Object.hasOwn(values, name)) {
      throw new Error('Missing Wasm ' + kind + ': ' + name)
    }
  }

  return Object.fromEntries(
    Object.entries(values).filter(([name]) => names.has(name))
  )
}

function selectWasmAbi(
  abi: WasmAbi,
  names: ReadonlySet<string>,
  extraExports: string[] = []
) {
  const operations = selectEntries(abi.operations, names, 'operation')
  const required = new Set(extraExports)

  for (const operation of Object.values(operations)) {
    required.add(operation.export)
  }

  return { operations, exports: selectEntries(abi.exports, required, 'export') }
}

export function runtimeParserProtocol(
  manifest: ProtocolSource,
  parser: WasmAbi
) {
  // The parser also owns memory and metadata exports without corresponding operations.
  const selected = selectWasmAbi(
    manifest.abi,
    new Set(Object.keys(parser.operations)),
    Object.keys(parser.exports)
  )
  const { schemas } = resolveOperationSchemas(
    selected.operations,
    manifest.processing
  )

  return {
    documentFormat: manifest.documentFormat,
    abi: { ...manifest.abi, ...selected },
    schemas
  }
}

export function extensionProtocol(
  manifest: ProtocolSource,
  names: ReadonlySet<string>
) {
  const abi = selectWasmAbi(manifest.abi, names)
  const { schemas, bindings } = resolveOperationSchemas(
    abi.operations,
    manifest.processing
  )
  const id = semanticContractId({
    documentFormat: manifest.documentFormat,
    payloadLayout: [],
    abi,
    nodes: {},
    processingLimits: manifest.processingLimits,
    processing: schemas
  })

  return { id, ...abi, bindings }
}
