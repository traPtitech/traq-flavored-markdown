import path from 'node:path'

import { kotlinContracts } from '../../../../tools/contracts/emitters/kotlin.ts'
import {
  block,
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { readManifest } from '../../../../tools/contracts/io/io.ts'
import { OutputManifest } from '../../../../tools/contracts/io/output-manifest.ts'
import {
  type ArtifactManifest,
  parseArtifactManifest
} from '../../../../tools/contracts/model/manifest.ts'
import {
  repositoryRoot,
  runtimeTraqRoot
} from '../../../../tools/workspace/paths.ts'
import { processingFiles } from '../../../sdk/scripts/codegen/processing.ts'
import { extensionProtocolId } from '../../../sdk/scripts/contract-identity.ts'
import { exportNativeAbi } from './native-abi.ts'
import { nativeContractId } from './native-contract.ts'
import { exportNodeContracts } from './node-contracts.ts'

const processingExtensionName = 'traq.processing'

// Both entry points must accept the same job variants and decode the same results.
export function validateProjectionContracts(manifest: ArtifactManifest) {
  const { prepareParser, configureProcessor, parsePrepared, process } =
    manifest.abi.operations
  const results = parsePrepared?.projections
  if (!results || !process?.projections) {
    throw new Error('Missing projection results')
  }

  for (const operation of [prepareParser, configureProcessor]) {
    const schema =
      operation?.requestSchema && manifest.processing[operation.requestSchema]
    const jobs =
      schema &&
      schema.definitions.find(def => def.name === 'DocumentProjection')?.shape
    if (!jobs || jobs.kind !== 'union') {
      throw new Error('Missing DocumentProjection')
    }

    const kinds = new Set<string>()

    for (const variant of jobs.variants) {
      if (variant.kind !== 'object') {
        throw new Error('Invalid projection variant')
      }
      const tag = variant.fields.find(field => field.name === 'kind')?.shape
      const options = variant.fields.find(
        field => field.name === 'options'
      )?.shape
      if (
        tag?.kind !== 'literal' ||
        (options && options.kind !== 'reference')
      ) {
        throw new Error('Invalid projection fields')
      }

      const kind = tag.value
      const job = results[kind]
      const existing = process.projections[kind]
      if (
        !job ||
        !existing ||
        job.options !== options?.name ||
        existing.options !== job.options ||
        existing.result !== job.result
      ) {
        throw new Error('Inconsistent projection contract for ' + kind)
      }

      kinds.add(kind)
    }

    if (
      kinds.size !== Object.keys(results).length ||
      kinds.size !== Object.keys(process.projections).length
    ) {
      throw new Error('Unexpected projection results')
    }
  }
}

export async function planTraqBindings(input?: string) {
  const manifest = await readManifest(
    input ?? (await exportNodeContracts()),
    parseArtifactManifest
  )
  const { originBytes, projectionJobs } = manifest.processingLimits

  if (originBytes === undefined || projectionJobs === undefined) {
    throw new Error('Missing traQ processing limits')
  }

  validateProjectionContracts(manifest)
  const processingOperations = new Set(manifest.processingOperations)
  const processingId = extensionProtocolId(manifest, processingOperations)
  const operations = Object.fromEntries(
    Object.entries(manifest.abi.operations)
      .filter(([name]) => processingOperations.has(name))
      .map(([name, op]) => [name, { name, ...op }])
  )
  const exports = Object.fromEntries(
    Object.values(operations).map(op => [
      op.export,
      manifest.abi.exports[op.export]
    ])
  )

  const names = new Set<string>()

  for (const operation of Object.values(operations)) {
    if (operation.requestSchema) names.add(operation.requestSchema)
    if (operation.responseSchema) names.add(operation.responseSchema)

    for (const job of Object.values(operation.projections ?? {})) {
      if (job.options) names.add(job.options)
      if (manifest.processing[job.result]?.shape.kind !== 'string') {
        names.add(job.result)
      }
    }
  }

  const roots = Array.from(names).sort()
  const schemas = Object.fromEntries(
    Object.entries(manifest.processing).filter(([name]) => names.has(name))
  )
  const files = processingFiles(schemas, {
    goPackage: 'traqruntime',
    goRoots: roots,
    goNames: {
      ParserOptions: 'wireParserOptions',
      ProcessorOptions: 'wireProcessorOptions',
      DocumentOutput: 'wireDocumentOutput',
      DocumentProjection: 'wireDocumentProjection',
      ReferenceEmbeddingPlan: 'wireReferenceEmbeddingPlan',
      ReferenceEmbeddingCandidate: 'wireReferenceEmbeddingCandidate',
      ReferenceKind: 'wireReferenceKind'
    }
  })
  files.set(
    'kotlin/src/commonMain/kotlin/jp/traq/markdown/runtime/traq/GeneratedProcessing.kt',
    kotlinContracts('runtime.traq', Object.values(schemas), {
      wireTypes: [
        'ReferenceEmbeddingPlan',
        'ReferenceEmbeddingCandidate',
        'ReferenceKind'
      ],
      internal: [
        'MessageExtractorOptions',
        'PlainTextRendererOptions',
        'ParserOptions',
        'ProcessorOptions',
        'DocumentOutput',
        'DocumentProjection'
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
      `internal const val CONTRACT_ID = ${JSON.stringify(nativeContractId(manifest))}`,
      `internal const val MAX_ORIGIN_BYTES = ${originBytes}L`
    )
  )

  files.set(
    'crates/c-api/src/generated_contract.rs',
    sourceFile(
      '// Generated from the Rust wire contract. Do not edit.',
      lines(
        'pub(crate) const CONTRACT_ID: &str =',
        `    ${JSON.stringify(nativeContractId(manifest))};`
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
      `export const processingExtension = Object.freeze(${JSON.stringify({ name: processingExtensionName, id: processingId, exports })} as const)`
    )
  )

  const strings = (values: string[]) =>
    `[]string{${values.map(value => JSON.stringify(value)).join(',')}}`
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
      Object.values(operations).map(
        op =>
          `var operation${op.name[0]!.toUpperCase() + op.name.slice(1)} = binding.Operation{Name:${JSON.stringify(op.name)}, Export:${JSON.stringify(op.export)}, Input:${JSON.stringify(op.input)}, Params:${strings(op.params)}, Result:${JSON.stringify(op.result)}, Configuration:${op.configuration}}`
      ),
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
              Object.entries(exports).map(
                ([name, signature]) =>
                  `${JSON.stringify(name)}: {Params:${strings(signature!.params)}, Results:${strings(signature!.results)}},`
              ),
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
