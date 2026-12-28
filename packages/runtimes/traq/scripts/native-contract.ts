import type { ArtifactManifest } from '../../../../tools/contracts/model/manifest.ts'
import {
  operationSchemas,
  semanticContractId
} from '../../../sdk/scripts/contract-identity.ts'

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
    ...operationSchemas(manifest, operations),
    grammarCatalog: manifest.grammarCatalog,
    processingLimits: manifest.processingLimits,
    limits: { inputBytes, outputBytes, document }
  })
}
