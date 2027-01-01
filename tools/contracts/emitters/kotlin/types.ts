import type { ContractShape } from '../../model/ir.ts'
import type { Shape } from '../../model/schema.ts'
import { lines } from '../source.ts'
import { doubleLiteral, indent, quote } from './source.ts'

export type KotlinField = {
  key: string
  name: string
  type: KotlinType
  initializer: string | undefined
  checks: string[]
}

type KotlinVariant = {
  tag: string
  name: string
  fields: KotlinField[]
}

type KotlinRecord = {
  kind: 'record'
  fields: KotlinField[]
  payload: boolean
  companion: string | undefined
}

export type KotlinDeclaration = { name: string; internal: boolean } & (
  | KotlinRecord
  | { kind: 'value'; inner: KotlinType; checks: string[] }
  | { kind: 'alias'; target: KotlinType }
  | { kind: 'enum'; literal: boolean; entries: { key: string; name: string }[] }
  | {
      kind: 'union'
      discriminator: string
      variants: KotlinVariant[]
      shared: KotlinField[]
    }
)

export type KotlinType =
  | KotlinDeclaration
  | { kind: 'scalar'; name: 'String' | 'Boolean' | 'Double' | 'Long' | 'Int' }
  | { kind: 'literal'; name: 'String' }
  | { kind: 'span'; name: 'Span' }
  | { kind: 'list' | 'nullable'; name: string; inner: KotlinType }

export function underlying(type: KotlinType) {
  while (type.kind === 'alias') type = type.target
  return type
}

export function kotlinType(
  shape: ContractShape,
  lookup: (name: string) => KotlinType,
  imports: { lists: boolean }
): KotlinType {
  switch (shape.kind) {
    case 'literal':
      return { kind: 'literal', name: 'String' }
    case 'string':
      return { kind: 'scalar', name: 'String' }
    case 'boolean':
      return { kind: 'scalar', name: 'Boolean' }
    case 'integer':
      return {
        kind: 'scalar',
        name: shape.max > 2147483647 || shape.min < -2147483648 ? 'Long' : 'Int'
      }
    case 'number':
      return { kind: 'scalar', name: 'Double' }
    case 'reference':
      return lookup(shape.name)
    case 'array': {
      imports.lists = true
      const inner = kotlinType(shape.items, lookup, imports)
      return {
        kind: 'list',
        name: `SnapshotList<${inner.name}>`,
        inner
      }
    }
    case 'nullable': {
      const inner = kotlinType(shape.inner, lookup, imports)
      if (underlying(inner).kind === 'nullable') {
        throw new Error('Nested nullable Kotlin type: ' + inner.name)
      }

      return { kind: 'nullable', name: inner.name + '?', inner }
    }
    default:
      throw new Error('Unsupported inline Kotlin shape: ' + shape.kind)
  }
}

export function constraints(
  name: string,
  shape: Shape,
  imports: { scalarCount: boolean },
  lookup: (name: string) => KotlinType
): string[] {
  if (shape.name) {
    const type = underlying(lookup(shape.name))
    if (type.kind === 'value' || type.kind === 'enum') return []
  }

  function nested(inner: Shape, operation: string) {
    const checks = constraints('it', inner, imports, lookup)
    return checks.length
      ? [lines(`${name}${operation} {`, indent(lines(checks)), '}')]
      : []
  }

  switch (shape.kind) {
    case 'literal':
      return [`require(${name} == ${quote(shape.value)})`]
    case 'string': {
      const { minLength, maxLength } = shape
      if (minLength === undefined && maxLength === undefined) return []

      imports.scalarCount = true
      const count = `${name}.unicodeScalarCount()`
      if (minLength === undefined) return [`require(${count} <= ${maxLength})`]
      if (maxLength === undefined) return [`require(${count} >= ${minLength})`]
      return [`require(${count} in ${minLength}L..${maxLength}L)`]
    }
    case 'integer':
      return [`require(${name} >= ${shape.min} && ${name} <= ${shape.max})`]
    case 'number':
      return [
        `require(${name} >= ${doubleLiteral(shape.min)} && ${name} <= ${doubleLiteral(shape.max)})`
      ]
    case 'nullable':
      return nested(shape.inner, '?.let')
    case 'array':
      return [
        ...(shape.minItems === undefined
          ? []
          : [`require(${name}.size >= ${shape.minItems})`]),
        ...(shape.maxItems === undefined
          ? []
          : [`require(${name}.size <= ${shape.maxItems})`]),
        ...nested(shape.items, '.forEach')
      ]
    default:
      return []
  }
}
