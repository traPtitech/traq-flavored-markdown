import {
  type Source,
  block,
  lines,
  quoted,
  sections,
  sourceFile
} from '../source.ts'
import { goIdentifier } from './names.ts'
import type { GoField, GoType } from './types.ts'

export const checked = (expression: string, failure = 'return err') =>
  `if err := ${expression}; err != nil { ${failure} }`

export const inlineFunction = (signature: string, result: string) =>
  `${signature} { return ${result} }`

export const goFunction = (signature: string, ...body: Source[]) =>
  block(`${signature} {`, sections(body))

export type GoFragment = { source: string; imports: ReadonlySet<GoImport> }

const importPaths = {
  json: 'encoding/json',
  fmt: 'fmt',
  utf8: 'unicode/utf8',
  contract:
    'github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract',
  ast: 'github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast',
  syntax: 'github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax'
} as const

export type GoImport = keyof typeof importPaths

export const goFragment = (
  source: string,
  imports: readonly GoImport[] = []
): GoFragment => ({ source, imports: new Set(imports) })

export const mergeGo = (...fragments: GoFragment[]): GoFragment => ({
  source: sections(fragments.map(fragment => fragment.source)),
  imports: new Set(fragments.flatMap(fragment => [...fragment.imports]))
})

export function goFile(packageName: string, fragment: GoFragment) {
  goIdentifier(packageName)

  const imports = Object.entries(importPaths).filter(([name]) =>
    fragment.imports.has(name as GoImport)
  )

  return sourceFile(
    '// Code generated from Rust contracts. DO NOT EDIT.',
    'package ' + packageName,
    imports.length > 0 &&
      block('import (', lines(imports.map(([, path]) => quoted(path))), ')'),
    fragment.source
  )
}

export function goType(value: GoType): string {
  switch (value.kind) {
    case 'nullable':
      return value.alias ?? '*' + goType(value.inner)
    case 'array':
      return value.numericBytes
        ? 'contract.Uint8Array'
        : '[]' + goType(value.items)
    case 'object':
      return block('struct {', fields(value.fields))
    default:
      return value.type
  }
}

export function fields(fields: readonly GoField[]): string {
  return lines(
    fields.map(field => {
      const type = goType(field.value)
      const storage =
        field.storage === 'pointer'
          ? '*' + type
          : field.storage === 'nullable'
            ? 'contract.NullableField[' + goType(field.value.inner) + ']'
            : type

      return (
        field.name +
        ' ' +
        storage +
        ' `json:' +
        quoted(field.key + field.tag) +
        '`'
      )
    })
  )
}
