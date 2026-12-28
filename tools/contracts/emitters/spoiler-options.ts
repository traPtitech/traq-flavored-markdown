import { invalid, record, string } from '../model/input.ts'
import { quoted } from '../model/schema.ts'
import { GoNames, fieldName } from './go-names.ts'
import { enumName, indent, quote } from './kotlin-types.ts'
import { block, lines, sourceFile } from './source.ts'

export function spoilerOptions(input: unknown) {
  if (!Array.isArray(input) || !input.length) invalid('spoiler delimiters')

  const names = new GoNames('spoiler delimiters')
  const markers = new Set<string>()
  const delimiters = input.map((value, index) => {
    const path = `spoiler[${index}]`
    const entry = record(value, path)
    const variant = string(entry.variant, path + '.variant')
    const marker = string(entry.marker, path + '.marker')

    if (!/^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/.test(variant)) {
      invalid(path + '.variant')
    }

    if (!marker || markers.has(marker)) invalid(path + '.marker')

    markers.add(marker)
    return {
      marker,
      variant,
      goName: names.add('Spoiler' + fieldName(variant))
    }
  })

  const header = '// Generated from Rust spoiler delimiters. Do not edit.'
  const typescript = sourceFile(
    header,
    block(
      'export const delimiters = Object.freeze({',
      delimiters.map(
        ({ marker, variant }) => `[${quoted(marker)}]: ${quoted(variant)},`
      ),
      '} as const)'
    ),
    'export type SpoilerOptions = { readonly delimiter?: keyof typeof delimiters }'
  )

  const go = sourceFile(
    lines(
      '// Code generated from Rust spoiler delimiters. DO NOT EDIT.',
      'package traq'
    ),
    'type SpoilerDelimiter string',
    block(
      'const (',
      delimiters.map(
        ({ goName, variant }) =>
          `${goName} SpoilerDelimiter = ${quoted(variant)}`
      ),
      ')'
    ),
    block('type SpoilerOptions struct {', 'Delimiter SpoilerDelimiter')
  )

  const kotlin = sourceFile(
    lines(header, 'package jp.traq.markdown.plugins.traq'),
    block(
      'enum class SpoilerDelimiter(internal val variant: String) {',
      delimiters.map(({ variant }) =>
        indent(`${enumName(variant)}(${quote(variant)}),`)
      )
    ),
    'data class SpoilerOptions(val delimiter: SpoilerDelimiter? = null)'
  )

  return { typescript, go, kotlin }
}
