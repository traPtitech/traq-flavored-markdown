import { type ContractField, type ContractShape } from '../model/ir.ts'
import { lines, sections } from './source.ts'

export const quote = (value: string) =>
  JSON.stringify(value).replaceAll('$', '\\$')
export const indent = (value: string) => value.replace(/^(?=.)/gm, '    ')
export const typeName = (name: string) =>
  name === 'List' ? 'MarkdownList' : name

export function enumName(value: string) {
  const markers: Record<string, string> = {
    '+': 'PLUS',
    '-': 'DASH',
    '*': 'ASTERISK'
  }
  const name =
    markers[value] ??
    value
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .replaceAll('-', '_')
      .toUpperCase()
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    throw new Error('Invalid Kotlin enum value: ' + value)
  }
  return name
}

export function type(shape: ContractShape): string {
  switch (shape.kind) {
    case 'string':
      return 'String'
    case 'boolean':
      return 'Boolean'
    case 'integer':
      return shape.max > 2147483647 || shape.min < -2147483648 ? 'Long' : 'Int'
    case 'number':
      return 'Double'
    case 'reference':
      return shape.name
    case 'array':
      return `kotlin.collections.List<${type(shape.items)}>`
    case 'nullable':
      return type(shape.inner) + '?'
    default:
      throw new Error('Unsupported inline Kotlin shape: ' + shape.kind)
  }
}

function parameter(field: ContractField) {
  const { name, shape } = field
  if (!/^[a-z][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error('Invalid Kotlin field: ' + name)
  }
  const declaration = `val ${name}: ${type(shape)}`
  if (field.required) return declaration
  if (
    shape.kind === 'nullable' &&
    (field.default === null || field.default === undefined)
  ) {
    return declaration + ' = null'
  }
  if (typeof field.default === 'string') {
    if (shape.kind === 'reference') {
      return declaration + ' = ' + shape.name + '.' + enumName(field.default)
    }
    if (shape.kind === 'string') {
      return declaration + ' = ' + quote(field.default)
    }
  }
  if (typeof field.default === 'number') {
    const literal = Object.is(field.default, -0) ? '-0' : String(field.default)
    const value = shape.kind === 'nullable' ? shape.inner : shape

    if (value.kind === 'number' && !/[.e]/i.test(literal)) {
      return declaration + ' = ' + literal + '.0'
    }

    return declaration + ' = ' + literal
  }

  if (typeof field.default === 'boolean') {
    return declaration + ' = ' + String(field.default)
  }
  throw new Error('Unsupported Kotlin default: ' + name)
}

function constraints(name: string, shape: ContractShape): string[] {
  function nested(inner: ContractShape, operation: string) {
    const checks = constraints('it', inner)
    return checks.length
      ? [lines(`${name}${operation} {`, indent(lines(checks)), '}')]
      : []
  }

  switch (shape.kind) {
    case 'string': {
      const { minLength, maxLength } = shape
      if (minLength === undefined && maxLength === undefined) return []

      const count = `${name}.unicodeScalarCount()`
      if (minLength === undefined) return [`require(${count} <= ${maxLength})`]
      if (maxLength === undefined) return [`require(${count} >= ${minLength})`]
      return [`require(${count} in ${minLength}L..${maxLength}L)`]
    }
    case 'integer':
    case 'number':
      return [`require(${name} >= ${shape.min} && ${name} <= ${shape.max})`]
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

function dataClass(
  name: string,
  fields: ContractField[],
  parent = '',
  companion?: string
) {
  const suffix = parent ? ' : ' + parent : ''
  if (!fields.length) return 'data object ' + name + suffix
  const declaration = lines(
    'data class ' + name + '(',
    indent(fields.map(field => parameter(field) + ',').join('\n')),
    ')' + suffix
  )
  const checks = fields.flatMap(field => constraints(field.name, field.shape))
  if (!checks.length && !companion) return declaration
  return lines(
    declaration + ' {',
    indent(
      sections(
        checks.length > 0 && lines('init {', indent(lines(checks)), '}'),
        companion && lines('companion object {', indent(companion), '}')
      )
    ),
    '}'
  )
}

export function variantClass(tag: string) {
  return tag.replace(/(^|_)([a-z])/g, (_, prefix: string, letter: string) =>
    letter.toUpperCase()
  )
}

export function definition(
  name: string,
  shape: ContractShape,
  payload: boolean,
  internal: boolean,
  serializable: boolean,
  companion?: string
): string {
  const visibility = internal ? 'internal ' : ''
  switch (shape.kind) {
    case 'string':
      if (shape.minLength !== undefined || shape.maxLength !== undefined) {
        throw new Error('Unsupported bounded Kotlin string alias: ' + name)
      }
      return `${visibility}typealias ${name} = String`
    case 'object':
      return lines(
        serializable && '@Serializable',
        visibility +
          dataClass(name, shape.fields, payload ? 'Payload' : '', companion)
      )
    case 'enum': {
      const names = shape.values.map(enumName)
      if (new Set(names).size !== names.length) {
        throw new Error('Conflicting Kotlin enum names in ' + name)
      }
      return lines(
        serializable && '@Serializable',
        `${visibility}enum class ${name} {`,
        shape.values.map((v, i) =>
          serializable
            ? `    @SerialName(${quote(v)}) ${names[i]},`
            : `    ${names[i]},`
        ),
        '}'
      )
    }
    case 'union': {
      if (shape.discriminator !== 'type') {
        throw new Error('Expected a tagged Kotlin union: ' + name)
      }
      const variants = shape.variants.map(variant => {
        if (variant.kind !== 'object') {
          throw new Error('Expected a Kotlin union object')
        }
        const tag = variant.fields.find(f => f.name === 'type')?.shape
        if (
          tag?.kind !== 'literal' ||
          !/^[a-z][a-zA-Z0-9_]*$/.test(tag.value)
        ) {
          throw new Error('Invalid Kotlin union tag')
        }
        const variantName = variantClass(tag.value)
        return lines(
          serializable && '@Serializable',
          serializable && `@SerialName(${quote(tag.value)})`,
          dataClass(
            variantName,
            variant.fields.filter(f => f.name !== 'type'),
            name
          )
        )
      })
      return lines(
        serializable && '@Serializable',
        `${visibility}sealed interface ${name} {`,
        indent(sections(variants)),
        '}'
      )
    }
    default:
      return `${visibility}typealias ${name} = ${type(shape)}`
  }
}
