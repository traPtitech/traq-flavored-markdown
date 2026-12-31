import { type ContractField, type ContractShape } from '../../model/ir.ts'
import { type VariantFields } from '../../model/schema.ts'
import { lines, sections } from '../source.ts'

export const quote = (value: string) =>
  JSON.stringify(value).replaceAll('$', '\\$')
export const indent = (value: string) => value.replace(/^(?=.)/gm, '    ')
export const typeName = (name: string) =>
  name === 'List' ? 'MarkdownList' : name

export function checkKotlinNames(names: string[], scope: string) {
  const seen = new Set<string>()

  for (const name of names) {
    if (seen.has(name)) {
      throw new Error(`Conflicting Kotlin ${scope}: ${name}`)
    }

    seen.add(name)
  }
}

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
    case 'literal':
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
  const value = shape.kind === 'nullable' ? shape.inner : shape

  if (typeof field.default === 'string') {
    if (value.kind === 'reference') {
      return declaration + ' = ' + value.name + '.' + enumName(field.default)
    }

    if (value.kind === 'string' || value.kind === 'literal') {
      return declaration + ' = ' + quote(field.default)
    }
  }

  if (typeof field.default === 'number') {
    const literal = Object.is(field.default, -0) ? '-0' : String(field.default)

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
    case 'literal':
      return [`require(${name} == ${quote(shape.value)})`]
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
  companion?: string,
  overrides = new Set<string>()
) {
  const suffix = parent ? ' : ' + parent : ''
  if (!fields.length) return 'data object ' + name + suffix
  const declaration = lines(
    'data class ' + name + '(',
    indent(
      fields
        .map(
          field =>
            (overrides.has(field.name) ? 'override ' : '') +
            parameter(field) +
            ','
        )
        .join('\n')
    ),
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
  shape: Exclude<ContractShape, { kind: 'union' }>,
  payload: boolean,
  internal: boolean,
  serializable: boolean,
  companion?: string
): string {
  const visibility = internal ? 'internal ' : ''

  switch (shape.kind) {
    case 'object':
      return lines(
        serializable && '@Serializable',
        visibility +
          dataClass(name, shape.fields, payload ? 'Payload' : '', companion)
      )
    case 'literal':
    case 'enum': {
      const values = shape.kind === 'literal' ? [shape.value] : shape.values
      const names = values.map(enumName)

      checkKotlinNames(names, 'enum names in ' + name)

      return lines(
        serializable && '@Serializable',
        `${visibility}enum class ${name} {`,
        values.map((v, i) =>
          serializable
            ? `    @SerialName(${quote(v)}) ${names[i]},`
            : `    ${names[i]},`
        ),
        '}'
      )
    }
    default:
      // Kotlin type aliases have no initializer to enforce value constraints.
      if (constraints(name, shape).length) {
        throw new Error('Unsupported constrained Kotlin type alias: ' + name)
      }

      return `${visibility}typealias ${name} = ${type(shape)}`
  }
}

export function unionDefinition(
  name: string,
  discriminator: string,
  variants: readonly VariantFields[],
  internal: boolean,
  serializable: boolean
): string {
  const visibility = internal ? 'internal ' : ''
  const names = variants.map(({ tag }) => variantClass(tag))
  checkKotlinNames(names, 'variant names in ' + name)

  const shared = (variants[0]?.fields ?? []).filter(
    field =>
      field.required &&
      variants.every(variant =>
        variant.fields.some(
          other =>
            other.name === field.name &&
            other.required &&
            type(other.shape) === type(field.shape)
        )
      )
  )
  const overrides = new Set(shared.map(field => field.name))

  const branches = variants.map(({ tag, fields }, index) => {
    if (!/^[a-z][a-zA-Z0-9_]*$/.test(tag)) {
      throw new Error('Invalid Kotlin union tag')
    }

    return lines(
      serializable && '@Serializable',
      serializable && `@SerialName(${quote(tag)})`,
      dataClass(names[index]!, fields, name, undefined, overrides)
    )
  })

  return lines(
    serializable && '@Serializable',
    serializable &&
      discriminator !== 'type' &&
      lines(
        '@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)',
        `@kotlinx.serialization.json.JsonClassDiscriminator(${quote(discriminator)})`
      ),
    `${visibility}sealed interface ${name} {`,
    indent(sections(lines(shared.map(parameter)), branches)),
    '}'
  )
}
