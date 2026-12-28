import path from 'node:path'

import { sourceFile } from '../../../../tools/contracts/emitters/source.ts'
import type { OutputManifest } from '../../../../tools/contracts/io/output-manifest.ts'
import { record, string } from '../../../../tools/contracts/model/input.ts'
import { kotlinSource } from '../../../../tools/workspace/paths.ts'

const roles = {
  prepareParser: { input: 'json', params: ['i32'], result: 'configuration' },
  parsePrepared: {
    input: 'text',
    params: ['i32', 'i32'],
    result: 'processing'
  },
  dropParser: { input: 'text', params: ['i32'], result: 'configuration' },
  configureProcessor: { input: 'json', params: [], result: 'configuration' },
  process: { input: 'document', params: [], result: 'processing' }
} as const

export async function addProjectionBindings(
  plan: OutputManifest,
  directory: string
) {
  const file = path.join(directory, 'document-modes.json')
  const modes = record(await Bun.file(file).json(), file)
  const omit = string(modes.omit, '$.omit')
  const plain = string(modes.plain, '$.plain')
  const withSyntax = string(modes.withSyntax, '$.withSyntax')
  const names = [omit, plain, withSyntax].map(value => JSON.stringify(value))

  if (
    Object.keys(modes).length !== names.length ||
    new Set(names).size !== names.length
  ) {
    throw new Error('Expected three distinct document modes')
  }

  const header = '// Generated from the projection contract. Do not edit.'

  plan.add(
    'sdk',
    'packages/sdk/typescript/src/generated/projection.ts',
    sourceFile(
      header,
      `export type DocumentOutput = ${names.join(' | ')}`,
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
    sourceFile(
      goHeader,
      'package wasm',
      ...Object.entries(roles).map(
        ([name, role]) => `func ${name}Role(op Operation) operationRole {
      return operationRole{op, "${role.input}", "${role.result}", ${role.params.length}}
    }`
      )
    )
  )
}
