import {
  type ContractField,
  type ContractShape,
  fieldPresence
} from '../../model/ir.ts'
import { type ContractModule } from '../../model/module.ts'
import {
  type Source,
  block,
  lines,
  quoted,
  sections,
  sourceFile
} from '../source.ts'
import { GoNames, fieldName, goIdentifier } from './names.ts'

export const typeName = fieldName
export function declarationName(name: string, context: GoContext) {
  const declaration = context.declarations.get(name)
  if (!declaration) throw new Error('Unknown Go declaration: ' + name)
  return declaration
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

// omitempty is lossless only when the Go zero value means the default or is invalid.
function omitZero(
  shape: ContractShape,
  value: unknown,
  context: GoContext
): boolean {
  const target =
    shape.kind === 'reference' ? context.module.expanded(shape.name) : shape

  switch (target.kind) {
    case 'nullable':
      return value === null
    case 'boolean':
      return value === false
    case 'integer':
    case 'number':
      return value === 0 || target.min > 0 || target.max < 0
    case 'string':
      return value === '' || (target.minLength ?? 0) > 0
    case 'enum':
      return value === '' || !target.values.includes('')
    case 'literal':
      return true
    case 'array':
      return Array.isArray(value) && value.length === 0
    default:
      return false
  }
}

export function goField(field: ContractField, context: GoContext) {
  const presence = fieldPresence(field)
  const shape = field.shape

  if (presence.kind === 'optional') {
    if (shape.kind !== 'nullable') {
      return { presence, storage: 'pointer', tag: ',omitempty' } as const
    }

    if (!context.collapseNullable) {
      return {
        presence,
        storage: 'nullable',
        inner: shape.inner,
        tag: ',omitzero'
      } as const
    }

    return { presence, storage: 'direct', tag: ',omitempty' } as const
  }

  const omit =
    presence.kind === 'defaulted' && omitZero(shape, presence.value, context)

  return { presence, storage: 'direct', tag: omit ? ',omitempty' : '' } as const
}

function fieldDeclaration(field: ContractField, context: GoContext) {
  const plan = goField(field, context)
  const name = fieldName(field.name)
  const tag = quoted(field.name + plan.tag)

  function fieldType() {
    switch (plan.storage) {
      case 'direct':
        return goType(field.shape, context)
      case 'pointer':
        return '*' + goType(field.shape, context)
      case 'nullable':
        useImports(context, 'contract')
        return 'contract.NullableField[' + goType(plan.inner, context) + ']'
    }
  }

  return name + ' ' + fieldType() + ' `json:' + tag + '`'
}

export const fields = (value: readonly ContractField[], context: GoContext) => {
  const names = new GoNames('struct fields')
  for (const field of value) names.add(fieldName(field.name))

  return lines(value.map(field => fieldDeclaration(field, context)))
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
  syntax: 'github.com/traPtitech/traq-flavored-markdown/packages/core/go/syntax'
} as const

type GoImport = keyof typeof importPaths

export type GoOptions = {
  reservedNames?: readonly string[]
  wireTypes?: readonly string[]
  privateTypes?: boolean
  publicEnumConstants?: readonly string[]
  externalTypes?: readonly string[]
  collapseNullable?: boolean
}

export type GoContext = {
  declarations: ReadonlyMap<string, string>
  enumConstants: ReadonlyMap<string, string>
  module: ContractModule
  imports: Set<GoImport>
  names: GoNames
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
      block('import (', lines(imports.map(([, path]) => quoted(path))), ')'),
    fragment.source
  )
}
