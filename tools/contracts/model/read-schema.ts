import { boolean, integer, invalid, record, string, strings } from './input.ts'
import type {
  ContractDefinition,
  ContractField,
  ContractShape,
  OperationSchema,
  ResolvedSchema
} from './ir.ts'
import { inspectSchema } from './schema.ts'

function checkKeys(
  input: Record<string, unknown>,
  path: string,
  allowed: string[]
) {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) invalid(path + '.' + key)
  }
}

function array<T>(
  value: unknown,
  path: string,
  parse: (entry: unknown, path: string) => T
): T[] {
  if (!Array.isArray(value)) invalid(path)
  return value.map((entry, index) => parse(entry, path + '[' + index + ']'))
}

function name(value: unknown, path: string) {
  const result = string(value, path)
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(result)) invalid(path)

  return result
}

function description(input: Record<string, unknown>, path: string) {
  return input.description === undefined
    ? {}
    : { description: string(input.description, path + '.description') }
}

function field(value: unknown, path: string): ContractField {
  const input = record(value, path)
  checkKeys(input, path, [
    'name',
    'required',
    'shape',
    'default',
    'description'
  ])

  return {
    name: string(input.name, path + '.name'),
    required: boolean(input.required, path + '.required'),
    shape: parseShape(input.shape, path + '.shape'),
    ...description(input, path),
    ...(Object.hasOwn(input, 'default') ? { default: input.default } : {})
  }
}

function bounds(
  input: Record<string, unknown>,
  path: string,
  minKey: string,
  maxKey: string
) {
  const min =
    input[minKey] === undefined
      ? undefined
      : integer(input[minKey], path + '.' + minKey)
  const max =
    input[maxKey] === undefined
      ? undefined
      : integer(input[maxKey], path + '.' + maxKey)
  if (min !== undefined && max !== undefined && min > max) invalid(path)

  return {
    ...(min !== undefined && { [minKey]: min }),
    ...(max !== undefined && { [maxKey]: max })
  }
}

function parseShape(value: unknown, path: string): ContractShape {
  const input = record(value, path)
  const kind = input.kind
  const keys = (...allowed: string[]) =>
    checkKeys(input, path, ['kind', ...allowed])

  switch (kind) {
    case 'boolean':
      keys()
      return { kind }

    case 'string':
      keys('minLength', 'maxLength')
      return { kind, ...bounds(input, path, 'minLength', 'maxLength') }

    case 'literal':
      keys('value')
      return { kind, value: string(input.value, path + '.value') }

    case 'enum': {
      keys('values')
      const values = strings(input.values, path + '.values')
      if (!values.length || new Set(values).size !== values.length) {
        invalid(path + '.values')
      }

      return { kind, values }
    }

    case 'integer': {
      keys('format', 'min', 'max')
      const { format } = input
      if (format !== 'uint8' && format !== 'uint16' && format !== 'uint32') {
        invalid(path + '.format')
      }

      const min = integer(input.min, path + '.min')
      const max = integer(input.max, path + '.max')
      if (
        min > max ||
        max > { uint8: 255, uint16: 65535, uint32: 0xffffffff }[format]
      ) {
        invalid(path)
      }

      return { kind, format, min, max }
    }

    case 'number': {
      keys('min', 'max')
      const { min, max } = input
      if (
        typeof min !== 'number' ||
        !Number.isFinite(min) ||
        typeof max !== 'number' ||
        !Number.isFinite(max) ||
        min > max
      ) {
        invalid(path)
      }

      return { kind, min, max }
    }

    case 'reference':
      keys('name')
      return { kind, name: name(input.name, path + '.name') }

    case 'nullable':
      keys('inner')
      return { kind, inner: parseShape(input.inner, path + '.inner') }

    case 'array':
      keys('items', 'minItems', 'maxItems')
      return {
        kind,
        items: parseShape(input.items, path + '.items'),
        ...bounds(input, path, 'minItems', 'maxItems')
      }

    case 'object': {
      keys('fields')
      const fields = array(input.fields, path + '.fields', field)
      if (new Set(fields.map(field => field.name)).size !== fields.length) {
        invalid(path + '.fields')
      }

      return { kind, fields }
    }

    case 'union': {
      keys('variants', 'discriminator')
      const variants = array(input.variants, path + '.variants', parseShape)
      const discriminator = string(input.discriminator, path + '.discriminator')
      if (variants.length < 2 || !/^[a-z][A-Za-z0-9_]*$/.test(discriminator)) {
        invalid(path + '.discriminator')
      }

      return { kind, variants, discriminator }
    }

    default:
      invalid(path + '.kind')
  }
}

function definition(
  value: unknown,
  path: string,
  extra: string[] = []
): ContractDefinition {
  const input = record(value, path)
  checkKeys(input, path, ['name', 'shape', 'description', ...extra])

  return {
    name: name(input.name, path + '.name'),
    shape: parseShape(input.shape, path + '.shape'),
    ...description(input, path)
  }
}

function readRoot(
  input: Record<string, unknown>,
  path: string,
  extra: string[]
): ResolvedSchema {
  const schema = {
    ...definition(input, path, ['definitions', ...extra]),
    definitions: array(input.definitions, path + '.definitions', definition)
  }

  inspectSchema(schema, path)
  return schema
}

export function parseSchema(value: unknown, path: string): ResolvedSchema {
  return readRoot(record(value, path), path, [])
}

export function parseOperationSchema(
  value: unknown,
  path: string
): OperationSchema {
  const input = record(value, path)
  const directions = strings(input.directions, path + '.directions')

  if (
    directions.length === 1 &&
    (directions[0] === 'request' || directions[0] === 'response')
  ) {
    return {
      ...readRoot(input, path, ['directions']),
      directions: [directions[0]]
    }
  }

  if (
    directions.length === 2 &&
    directions[0] === 'request' &&
    directions[1] === 'response'
  ) {
    return {
      ...readRoot(input, path, ['directions']),
      directions: ['request', 'response']
    }
  }

  invalid(path + '.directions')
}
