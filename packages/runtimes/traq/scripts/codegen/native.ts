import {
  lines,
  sourceFile
} from '../../../../../tools/contracts/emitters/source.ts'
import type { ArtifactManifest } from '../../../../../tools/contracts/model/manifest.ts'
import type { OutputManifest } from '../../../../../tools/workspace/generation/output-manifest.ts'
import { kotlinSource } from '../../../../../tools/workspace/paths.ts'
import { exportNativeAbi } from '../native-abi.ts'
import { nativeContractId } from '../native-contract.ts'

export async function addNativeBindings(
  plan: OutputManifest,
  manifest: ArtifactManifest,
  originBytes: number
) {
  const nativeId = nativeContractId(manifest)
  const nativeAbi = await exportNativeAbi()

  plan.add(
    'runtime-traq',
    kotlinSource('runtime-traq', 'runtime/traq/GeneratedContract.kt'),
    sourceFile(
      lines(
        '// Generated from the Rust wire contract. Do not edit.',
        'package jp.traq.markdown.runtime.traq'
      ),
      `internal const val CONTRACT_ID = ${JSON.stringify(nativeId)}`,
      `internal const val MAX_ORIGIN_BYTES = ${originBytes}L`
    )
  )

  plan.addPackageFile(
    'runtime-traq',
    'crates/c-api/src/generated_contract.rs',
    sourceFile(
      '// Generated from the Rust wire contract. Do not edit.',
      lines(
        'pub(crate) const CONTRACT_ID: &str =',
        `    ${JSON.stringify(nativeId)};`
      )
    )
  )

  plan.addPackageFile(
    'runtime-traq',
    'include/traq_markdown.h',
    nativeAbi.header
  )

  plan.addPackageFile(
    'runtime-traq',
    'crates/c-api/src/generated_abi.rs',
    sourceFile(
      '// Generated from the Rust C ABI. Do not edit.',
      lines(
        'pub(crate) const ABI_ID: &std::ffi::CStr =',
        `    c${JSON.stringify(nativeAbi.id)};`
      )
    )
  )
}
