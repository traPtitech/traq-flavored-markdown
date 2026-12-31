import path from 'node:path'

import {
  goOperations,
  goSignatures
} from '../../../../tools/contracts/emitters/go/abi.ts'
import { goContracts } from '../../../../tools/contracts/emitters/go/declarations.ts'
import { kotlinContracts } from '../../../../tools/contracts/emitters/kotlin/contracts.ts'
import {
  block,
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { typescriptContracts } from '../../../../tools/contracts/emitters/typescript/declarations.ts'
import { readManifest } from '../../../../tools/contracts/io/io.ts'
import { parseArtifactManifest } from '../../../../tools/contracts/model/manifest.ts'
import { OutputManifest } from '../../../../tools/workspace/generation/output-manifest.ts'
import {
  repositoryRoot,
  runtimeTraqRoot
} from '../../../../tools/workspace/paths.ts'
import { exportNativeAbi } from './native-abi.ts'
import { nativeContractId } from './native-contract.ts'
import { processingContract } from './processing-contract.ts'

export async function planTraqBindings(input: string) {
  const manifest = await readManifest(input, parseArtifactManifest)
  const {
    contracts: processing,
    operations: selected,
    extension,
    originBytes
  } = processingContract(manifest)
  const { name: processingExtensionName, id: processingId, exports } = extension
  const operations = Object.fromEntries(
    Object.entries(selected).map(([name, op]) => [name, { name, ...op }])
  )
  const nativeId = nativeContractId(manifest)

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
  const files = new Map<string, string>()
  files.set(
    'typescript/src/generated/processing.ts',
    typescriptContracts(processing)
  )
  files.set(
    'go/generated_processing.go',
    goContracts('traqruntime', processing, {
      wireTypes: [...requests, ...embedding]
    })
  )

  files.set(
    'kotlin/src/commonMain/kotlin/jp/traq/markdown/runtime/traq/GeneratedProcessing.kt',
    kotlinContracts('runtime.traq', processing, {
      wireTypes: embedding,
      internal: [
        'MessageExtractorOptions',
        'PlainTextRendererOptions',
        ...requests
      ]
    })
  )

  files.set(
    'kotlin/src/commonMain/kotlin/jp/traq/markdown/runtime/traq/GeneratedContract.kt',
    sourceFile(
      lines(
        '// Generated from the Rust wire contract. Do not edit.',
        'package jp.traq.markdown.runtime.traq'
      ),
      `internal const val CONTRACT_ID = ${JSON.stringify(nativeId)}`,
      `internal const val MAX_ORIGIN_BYTES = ${originBytes}L`
    )
  )

  files.set(
    'crates/c-api/src/generated_contract.rs',
    sourceFile(
      '// Generated from the Rust wire contract. Do not edit.',
      lines(
        'pub(crate) const CONTRACT_ID: &str =',
        `    ${JSON.stringify(nativeId)};`
      )
    )
  )

  const nativeAbi = await exportNativeAbi()
  files.set('include/traq_markdown.h', nativeAbi.header)
  files.set(
    'crates/c-api/src/generated_abi.rs',
    sourceFile(
      '// Generated from the Rust C ABI. Do not edit.',
      lines(
        'pub(crate) const ABI_ID: &std::ffi::CStr =',
        `    c${JSON.stringify(nativeAbi.id)};`
      )
    )
  )

  files.set(
    'typescript/src/generated/abi.ts',
    sourceFile(
      '// Generated from the Rust processing ABI. Do not edit.',
      `export const wasmContractId = ${JSON.stringify(manifest.contractId)}`,
      `export const processingLimits = Object.freeze(${JSON.stringify(manifest.processingLimits)} as const)`,
      `export const operations = Object.freeze(${JSON.stringify(operations)} as const)`,
      `export const processingExtension = Object.freeze(${JSON.stringify(extension)} as const)`
    )
  )

  files.set(
    'go/generated_abi.go',
    sourceFile(
      '// Code generated from the Rust processing ABI. DO NOT EDIT.',
      'package traqruntime',
      lines(
        'import (',
        'binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/spi"',
        ')'
      ),
      `const inputBytes = ${manifest.limits.inputBytes}`,
      `const maxOriginBytes = ${originBytes}`,
      `const wasmContractID = ${JSON.stringify(manifest.contractId)}`,
      goOperations(operations),
      'const processingExtensionName = ' +
        JSON.stringify(processingExtensionName),
      'const processingExtensionID = ' + JSON.stringify(processingId),
      '// ProcessingExtension describes the Wasm contract for traQ processing.',
      block(
        'func ProcessingExtension() binding.WasmExtension {',
        block(
          'return binding.WasmExtension{',
          lines(
            'Name: processingExtensionName,',
            'ID: processingExtensionID,',
            block(
              'Exports: map[string]binding.Signature{',
              goSignatures(exports),
              '},'
            )
          )
        )
      )
    )
  )

  const plan = new OutputManifest()

  for (const [name, source] of files) {
    plan.add(
      'runtime-traq',
      path.relative(repositoryRoot, path.join(runtimeTraqRoot, name)),
      source
    )
  }

  return plan
}
