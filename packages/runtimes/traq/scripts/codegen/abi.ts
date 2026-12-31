import {
  goOperations,
  goSignatureMap
} from '../../../../../tools/contracts/emitters/go/abi.ts'
import {
  block,
  lines,
  sourceFile
} from '../../../../../tools/contracts/emitters/source.ts'
import {
  frozenConstant,
  typescriptOperations
} from '../../../../../tools/contracts/emitters/typescript/abi.ts'
import type { ArtifactManifest } from '../../../../../tools/contracts/model/manifest.ts'
import type { OutputManifest } from '../../../../../tools/workspace/generation/output-manifest.ts'
import type { ProcessingContract } from '../processing-contract.ts'

export function addAbiBindings(
  plan: OutputManifest,
  manifest: ArtifactManifest,
  { operations, extension, originBytes }: ProcessingContract
) {
  plan.addPackageFile(
    'runtime-traq',
    'typescript/src/generated/abi.ts',
    sourceFile(
      '// Generated from the Rust processing ABI. Do not edit.',
      `export const wasmContractId = ${JSON.stringify(manifest.contractId)}`,
      frozenConstant('processingLimits', manifest.processingLimits),
      typescriptOperations(operations),
      frozenConstant('processingExtension', extension)
    )
  )

  plan.addPackageFile(
    'runtime-traq',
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
      'const processingExtensionName = ' + JSON.stringify(extension.name),
      'const processingExtensionID = ' + JSON.stringify(extension.id),
      '// ProcessingExtension describes the Wasm contract for traQ processing.',
      block(
        'func ProcessingExtension() binding.WasmExtension {',
        block(
          'return binding.WasmExtension{',
          lines(
            'Name: processingExtensionName,',
            'ID: processingExtensionID,',
            `Exports: ${goSignatureMap(extension.exports)},`
          )
        )
      )
    )
  )
}
