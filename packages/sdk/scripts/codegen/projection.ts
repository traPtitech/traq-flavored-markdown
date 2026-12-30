import { goOperationRoles } from '../../../../tools/contracts/emitters/go-abi.ts'
import { sourceFile } from '../../../../tools/contracts/emitters/source.ts'
import type { OutputManifest } from '../../../../tools/workspace/generation/output-manifest.ts'
import { kotlinSource } from '../../../../tools/workspace/paths.ts'
import { readProjectionContract } from '../projection-contract.ts'

export async function addProjectionBindings(
  plan: OutputManifest,
  directory: string
) {
  const { modes, roles } = await readProjectionContract(directory)
  const { omit, plain, withSyntax } = modes
  const names = [omit, plain, withSyntax].map(value => JSON.stringify(value))
  const header = '// Generated from the projection contract. Do not edit.'

  plan.add(
    'sdk',
    'packages/sdk/typescript/src/generated/projection.ts',
    sourceFile(
      header,
      `export const documentModes = ${JSON.stringify(modes)} as const`,
      'export type DocumentOutput = keyof typeof documentModes',
      `export const projectionRoles = ${JSON.stringify(roles)} as const`
    )
  )

  plan.add(
    'sdk',
    kotlinSource('sdk', 'sdk/spi/GeneratedDocumentMode.kt'),
    sourceFile(
      header,
      'package jp.traq.markdown.sdk.spi',
      `@RuntimeImplementationApi
enum class DocumentMode(
    internal val wireName: String,
) {
    OMIT(${JSON.stringify(omit)}),
    PLAIN(${JSON.stringify(plain)}),
    WITH_SYNTAX(${JSON.stringify(withSyntax)}),
}`
    )
  )

  const goHeader =
    '// Code generated from the projection contract. DO NOT EDIT.'
  plan.add(
    'sdk',
    'packages/sdk/go/generated_projection.go',
    sourceFile(
      goHeader,
      'package markdown',
      'type documentOutput uint8',
      `const (
      noDocument documentOutput = iota
      documentOnly
      documentWithSyntax
    )`,
      `var documentModes = [...]string{${names.join(', ')}}`
    )
  )

  plan.add(
    'sdk',
    'packages/sdk/go/internal/wasm/generated_roles.go',
    sourceFile(goHeader, 'package wasm', ...goOperationRoles(roles))
  )
}
