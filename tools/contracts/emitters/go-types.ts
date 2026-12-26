import {
  type ContractField,
  type ContractModule,
  type ContractShape
} from '../model/ir.ts'
import { quoted as q } from '../model/schema.ts'
import { GoNames, fieldName, goIdentifier } from './go-names.ts'
import { type Source, block, lines, sections, sourceFile } from './source.ts'

type Definitions = ContractModule['definitions']

export const typeName = fieldName
export function declarationName(name: string, context: GoContext) {
  const goName = context.aliases[name] ?? typeName(name)
  return context.privateNames.has(name)
    ? goName.charAt(0).toLowerCase() + goName.slice(1)
    : goName
}

export function goType(shape: ContractShape, context: GoContext): string {
  switch (shape.kind) {
    case 'reference':
      return declarationName(shape.name, context)

    case 'string':
    case 'enum':
    case 'literal':
      return 'string'

    case 'boolean':
      return 'bool'

    case 'integer':
      return shape.format

    case 'number':
      return 'float64'

    case 'nullable':
      return '*' + goType(shape.inner, context)

    case 'array':
      return '[]' + goType(shape.items, context)

    case 'object':
      return block('struct {', fields(shape.fields, context))

    case 'union':
      throw new Error('Go unions must be named contracts')
  }
}

export const optional = (field: ContractField) =>
  !field.required && !Object.hasOwn(field, 'default')

function fieldType(field: ContractField, context: GoContext) {
  if (!optional(field)) return goType(field.shape, context)
  if (field.shape.kind !== 'nullable') return '*' + goType(field.shape, context)
  if (context.collapseNullable) return goType(field.shape, context)

  useImports(context, 'contract')
  return `contract.NullableField[${goType(field.shape.inner, context)}]`
}

function excludesEmptyString(
  shape: ContractShape,
  context: GoContext
): boolean {
  if (shape.kind === 'reference') {
    const definition = context.definitions.get(shape.name)
    if (!definition) throw new Error('Unresolved Go contract: ' + shape.name)

    return excludesEmptyString(definition.shape, context)
  }

  return shape.kind === 'enum'
    ? !shape.values.includes('')
    : shape.kind === 'literal' && shape.value !== ''
}

// A nonzero default must not hide a valid explicit zero value. String enums
// that exclude the Go zero value can safely reserve it for an omitted default.
const canOmit = (field: ContractField, context: GoContext) =>
  !field.required &&
  (!Object.hasOwn(field, 'default') ||
    field.default === null ||
    field.default === '' ||
    field.default === false ||
    field.default === 0 ||
    (Array.isArray(field.default) && field.default.length === 0) ||
    excludesEmptyString(field.shape, context))

export const fields = (value: readonly ContractField[], context: GoContext) => {
  const names = new GoNames('struct fields')
  for (const field of value) names.add(fieldName(field.name))

  return lines(
    value.map(
      field =>
        `${fieldName(field.name)} ${fieldType(field, context)} \`json:${q(
          field.name +
            (optional(field) &&
            field.shape.kind === 'nullable' &&
            !context.collapseNullable
              ? ',omitzero'
              : canOmit(field, context)
                ? ',omitempty'
                : '')
        )}\``
    )
  )
}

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
  syntax:
    'github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax',
  traq: 'github.com/traPtitech/traq-flavored-markdown/packages/plugins/traq/go',
  binding:
    'github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm'
} as const

type GoImport = keyof typeof importPaths

export type GoOptions = {
  names?: Record<string, string> | undefined
  privateNames?: ReadonlySet<string>
  externalNames?: ReadonlySet<string>
  collapseNullable?: boolean
}

export type GoContext = {
  aliases: Record<string, string>
  definitions: Definitions
  imports: Set<GoImport>
  names: GoNames
  privateNames: ReadonlySet<string>
  collapseNullable: boolean
}

export const useImports = (context: GoContext, ...imports: GoImport[]) => {
  for (const name of imports) context.imports.add(name)
}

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
      block(
        'import (',
        lines(
          imports.map(([name, path]) =>
            name === 'binding' ? 'binding ' + q(path) : q(path)
          )
        ),
        ')'
      ),
    fragment.source
  )
}
