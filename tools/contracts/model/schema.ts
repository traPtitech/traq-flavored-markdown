import {
  isRecord,
  jsonArray,
  jsonObject,
  jsonString,
  optionalField
} from '../../workspace/infrastructure/json.ts'

// Accept only the schema forms emitted for the supported payload types.
// Context-specific checks prevent silently discarding combined constraints.
export type RawSchema = {
  $schema?: string
  $defs?: Record<string, RawSchema>
  title?: string
  description?: string
  default?: unknown
  $ref?: string
  anyOf?: RawSchema[]
  oneOf?: RawSchema[]
  const?: unknown
  type?: string | string[]
  enum?: unknown[]
  format?: string | number
  minimum?: number | string
  maximum?: number | string
  items?: RawSchema
  properties?: Record<string, unknown>
  required?: string[]
  additionalProperties?: boolean
  [key: string]: unknown
}

export type NullableShape = { kind: 'nullable'; inner: Shape; name?: string }
export type EnumShape = { kind: 'enum'; values: string[]; name?: string }
export type LiteralShape = { kind: 'literal'; value: string; name?: string }
export type UnionShape = { kind: 'union'; variants: Shape[]; name?: string }

export type StringShape = {
  kind: 'string'
  name?: string
  minLength?: number
  maxLength?: number
}

export type BooleanShape = { kind: 'boolean'; name?: string }

export type NumberShape = {
  kind: 'number'
  min: number
  max: number
  name?: string
}

export type IntegerShape = {
  kind: 'integer'
  format: string
  min: number
  max: number
  name?: string
}

export type ArrayShape = {
  kind: 'array'
  items: Shape
  name?: string
  minItems?: number
  maxItems?: number
}

export type FieldShape = {
  name: string
  required: boolean
  shape: Shape
  description?: string
  default?: unknown
}

export type ObjectShape = {
  kind: 'object'
  fields: FieldShape[]
  name?: string
}

export type Shape =
  | NullableShape
  | EnumShape
  | LiteralShape
  | UnionShape
  | StringShape
  | BooleanShape
  | IntegerShape
  | NumberShape
  | ArrayShape
  | ObjectShape

const metadata = ['$schema', '$defs', 'title', 'description', 'default']

function keys(schema: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(schema)) {
    if (!metadata.includes(key) && !allowed.includes(key)) {
      throw new Error('Unsupported schema keyword: ' + key)
    }
  }
}

export function shape(
  input: unknown,
  root: unknown = input,
  references = new Set<string>()
): Shape {
  if (!isRecord(input)) throw new Error('Expected an object schema')
  const schema = input

  if (schema.$ref !== undefined) {
    keys(schema, ['$ref'])

    if (
      typeof schema.$ref !== 'string' ||
      !schema.$ref.startsWith('#/$defs/')
    ) {
      throw new Error('Only local schema references are supported')
    }

    if (references.has(schema.$ref)) {
      throw new Error('Recursive payload schemas are unsupported')
    }

    const defs = isRecord(root) && isRecord(root.$defs) ? root.$defs : undefined
    const target = defs?.[schema.$ref.slice(8)]
    if (!target) throw new Error('Unresolved schema reference: ' + schema.$ref)

    return {
      ...shape(target, root, new Set([...references, schema.$ref])),
      name: schema.$ref.slice(8)
    }
  }

  if (schema.oneOf !== undefined) {
    keys(schema, ['oneOf'])

    const variants = jsonArray(schema.oneOf, 'schema.oneOf')
    if (variants.length < 2) {
      throw new Error('Unions must have at least two variants')
    }

    return {
      kind: 'union',
      variants: variants.map(variant => shape(variant, root, references))
    }
  }

  if (schema.anyOf !== undefined || Array.isArray(schema.type)) {
    if (schema.anyOf !== undefined) keys(schema, ['anyOf'])

    const variants =
      schema.anyOf !== undefined
        ? jsonArray(schema.anyOf, 'schema.anyOf').map(value =>
            jsonObject(value, 'schema.anyOf variant')
          )
        : jsonArray(schema.type, 'schema.type').map(type =>
            type === 'null' ? { type } : { ...schema, type }
          )

    const real = variants.filter(variant => variant.type !== 'null')
    if (variants.length !== 2 || real.length !== 1 || !real[0]) {
      throw new Error('Only nullable unions are supported')
    }

    const nullVariant = variants.find(s => s.type === 'null')
    if (nullVariant) keys(nullVariant, ['type'])
    return { kind: 'nullable', inner: shape(real[0], root, references) }
  }

  if (schema.const !== undefined) {
    keys(schema, ['type', 'const'])

    if (
      typeof schema.const !== 'string' ||
      (schema.type && schema.type !== 'string')
    ) {
      throw new Error('Only string constants are supported')
    }

    return { kind: 'literal', value: schema.const }
  }

  if (schema.enum !== undefined) {
    keys(schema, ['type', 'enum'])

    const values = jsonArray(schema.enum, 'schema.enum')
    if (
      schema.type !== 'string' ||
      !values.length ||
      !values.every(value => typeof value === 'string')
    ) {
      throw new Error('Only nonempty string enums are supported')
    }

    return { kind: 'enum', values }
  }

  if (schema.type === 'string') {
    keys(schema, ['type', 'minLength', 'maxLength'])

    for (const bound of [schema.minLength, schema.maxLength]) {
      if (
        bound !== undefined &&
        (!Number.isSafeInteger(bound) || Number(bound) < 0)
      ) {
        throw new Error('Invalid string length bound')
      }
    }

    if (
      schema.minLength !== undefined &&
      schema.maxLength !== undefined &&
      Number(schema.minLength) > Number(schema.maxLength)
    ) {
      throw new Error('Invalid string length bounds')
    }

    return {
      kind: 'string',
      ...(schema.minLength !== undefined
        ? { minLength: Number(schema.minLength) }
        : {}),
      ...(schema.maxLength !== undefined
        ? { maxLength: Number(schema.maxLength) }
        : {})
    }
  }

  if (schema.type === 'boolean') {
    keys(schema, ['type'])
    return { kind: schema.type }
  }

  if (schema.type === 'integer') {
    keys(schema, ['type', 'format', 'minimum', 'maximum'])

    if (typeof schema.format !== 'string') {
      throw new Error('Unsupported integer representation or constraints')
    }

    const ranges: Record<string, [number, number]> = {
      uint8: [0, 255],
      uint16: [0, 65535],
      uint32: [0, 0xffffffff]
    }

    const range = ranges[schema.format]
    if (
      !range ||
      !Number.isSafeInteger(schema.minimum ?? range[0]) ||
      !Number.isSafeInteger(schema.maximum ?? range[1]) ||
      Number(schema.minimum ?? range[0]) < range[0] ||
      Number(schema.maximum ?? range[1]) > range[1] ||
      Number(schema.minimum ?? range[0]) > Number(schema.maximum ?? range[1])
    ) {
      throw new Error('Unsupported integer representation or constraints')
    }

    return {
      kind: 'integer',
      format: schema.format,
      min: Number(schema.minimum ?? range[0]),
      max: Number(schema.maximum ?? range[1])
    }
  }

  if (schema.type === 'number') {
    keys(schema, ['type', 'format', 'minimum', 'maximum'])

    const min = schema.minimum ?? -Number.MAX_VALUE,
      max = schema.maximum ?? Number.MAX_VALUE
    if (
      (schema.format !== undefined &&
        schema.format !== 'double' &&
        schema.format !== 'float') ||
      typeof min !== 'number' ||
      typeof max !== 'number' ||
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      min > max
    ) {
      throw new Error('Unsupported number representation or constraints')
    }

    return { kind: 'number', min, max }
  }

  if (schema.type === 'array') {
    keys(schema, ['type', 'items', 'minItems', 'maxItems'])
    if (!schema.items) throw new Error('Array schema missing items')

    for (const bound of [schema.minItems, schema.maxItems]) {
      if (
        bound !== undefined &&
        (!Number.isSafeInteger(bound) || Number(bound) < 0)
      ) {
        throw new Error('Invalid array bound')
      }
    }

    if (
      schema.minItems !== undefined &&
      schema.maxItems !== undefined &&
      Number(schema.minItems) > Number(schema.maxItems)
    ) {
      throw new Error('Invalid array bounds')
    }

    return {
      kind: 'array',
      items: shape(schema.items, root, references),
      ...(schema.minItems !== undefined
        ? { minItems: Number(schema.minItems) }
        : {}),
      ...(schema.maxItems !== undefined
        ? { maxItems: Number(schema.maxItems) }
        : {})
    }
  }

  if (schema.type === 'object') {
    keys(schema, ['type', 'properties', 'required', 'additionalProperties'])

    if (schema.additionalProperties !== false) {
      throw new Error('Payload objects must reject unknown fields')
    }

    const required =
      optionalField(schema.required, 'schema.required', jsonArray) ?? []
    const properties =
      optionalField(schema.properties, 'schema.properties', jsonObject) ?? {}
    if (
      !required.every(
        name => typeof name === 'string' && Object.hasOwn(properties, name)
      )
    ) {
      throw new Error('Required field lacks a property schema')
    }

    return {
      kind: 'object',
      fields: Object.entries(properties).map(([name, value]) => {
        const property = jsonObject(value, 'schema property ' + name)
        const description = optionalField(
          property.description,
          name + ' description',
          jsonString
        )
        return {
          name,
          required: required.includes(name),
          description,
          ...(Object.hasOwn(property, 'default')
            ? { default: property.default }
            : {}),
          shape: shape(property, root, references)
        }
      })
    }
  }

  throw new Error('Unsupported schema type: ' + schema.type)
}

export function typeName(schema: RawSchema) {
  const name = schema.title
  if (!name || !/^[A-Z][A-Za-z0-9_]*$/.test(name)) {
    throw new Error('Expected an exported payload type name')
  }

  return name
}

export const quoted = JSON.stringify
