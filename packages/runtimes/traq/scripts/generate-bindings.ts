import { goContracts } from '../../../../tools/contracts/emitters/go/declarations.ts'
import { kotlinContracts } from '../../../../tools/contracts/emitters/kotlin/contracts.ts'
import { typescriptContracts } from '../../../../tools/contracts/emitters/typescript/declarations.ts'
import { readManifest } from '../../../../tools/contracts/io/io.ts'
import { parseArtifactManifest } from '../../../../tools/contracts/model/manifest.ts'
import { OutputManifest } from '../../../../tools/workspace/generation/output-manifest.ts'
import { kotlinSource } from '../../../../tools/workspace/paths.ts'
import { addAbiBindings } from './codegen/abi.ts'
import { addNativeBindings } from './codegen/native.ts'
import { processingContract } from './processing-contract.ts'

export async function planTraqBindings(input: string) {
  const manifest = await readManifest(input, parseArtifactManifest)
  const processing = processingContract(manifest)
  const plan = new OutputManifest()

  const requests = [
    'ParserOptions',
    'ProcessorOptions',
    'DocumentOutput',
    'DocumentProjection'
  ]
  const embedding = [
    'ReferenceEmbeddingPlan',
    'ReferenceEmbeddingTarget',
    'ReferenceEmbeddingPrefix',
    'ReferenceKind'
  ]

  plan.addPackageFile(
    'runtime-traq',
    'typescript/src/generated/processing.ts',
    typescriptContracts(processing.contracts)
  )

  plan.addPackageFile(
    'runtime-traq',
    'go/generated_processing.go',
    goContracts('traqruntime', processing.contracts, {
      wireTypes: [...requests, ...embedding]
    })
  )

  plan.add(
    'runtime-traq',
    kotlinSource('runtime-traq', 'runtime/traq/GeneratedProcessing.kt'),
    kotlinContracts('runtime.traq', processing.contracts, {
      wireTypes: embedding,
      internal: [
        'MessageExtractorOptions',
        'PlainTextRendererOptions',
        ...requests
      ]
    })
  )

  await addNativeBindings(plan, manifest, processing.originBytes)
  addAbiBindings(plan, manifest, processing)

  return plan
}
