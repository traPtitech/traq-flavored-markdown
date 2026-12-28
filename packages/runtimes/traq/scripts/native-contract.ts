import type { ArtifactManifest } from '../../../../tools/contracts/model/manifest.ts'
import {
  operationSchemas,
  semanticContractId
} from '../../../sdk/scripts/contract-identity.ts'

// C handle creation and execution share these wire contracts with Wasm.
const nativeOperations = [
  'configureGrammar',
  'parse',
  'parseWithSyntax',
  'prepareParser',
  'parsePrepared',
  'configureProcessor',
  'process',
  'configureExtractor',
  'extract',
  'configureRenderer',
  'render'
]

export function nativeContractId(manifest: ArtifactManifest): string {
  const { inputBytes, outputBytes, document } = manifest.limits
  const operations = Object.fromEntries(
    nativeOperations.map(name => {
      const operation = manifest.abi.operations[name]
      if (!operation) throw new Error('Missing native operation: ' + name)

      const {
        input,
        result,
        requestSchema,
        responseSchema,
        projectionResponses
      } = operation

      return [
        name,
        { input, result, requestSchema, responseSchema, projectionResponses }
      ]
    })
  )

  return semanticContractId({
    documentFormat: manifest.documentFormat,
    payloadLayout: manifest.payloadLayout,
    abi: {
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
