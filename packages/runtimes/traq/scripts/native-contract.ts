import { semanticContractId } from '../../../../tools/contracts/model/identity.ts'
import {
  type ArtifactManifest,
  resolveOperationSchemas
} from '../../../../tools/contracts/model/manifest.ts'

export function nativeContractId(manifest: ArtifactManifest): string {
  const { inputBytes, outputBytes, document } = manifest.limits
  const operations = Object.fromEntries(
    Object.entries(manifest.abi.operations)
      .filter(([, op]) => op.native)
      .map(([name, operation]) => {
        const { input, result, requestSchema, responseSchema, projections } =
          operation

        return [
          name,
          { input, result, requestSchema, responseSchema, projections }
        ]
      })
  )

  return semanticContractId({
    documentFormat: manifest.documentFormat,
    payloadLayout: manifest.payloadLayout,
    abi: {
      parseModes: manifest.abi.parseModes,
      error: manifest.abi.error,
      operations,
      configurationReply: null
    },
    nodes: manifest.nodes,
    sourceText: manifest.sourceText,
    processing: resolveOperationSchemas(operations, manifest.processing)
      .schemas,
    grammarCatalog: manifest.grammarCatalog,
    processingLimits: manifest.processingLimits,
    limits: { inputBytes, outputBytes, document }
  })
}
