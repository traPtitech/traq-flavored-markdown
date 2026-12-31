import {
  type ContractField,
  type ContractShape,
  type ScalarShape,
  fieldPresence
} from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import { GoNames, fieldName } from './names.ts'

export type GoType =
  | (ScalarShape & { type: string })
  | { kind: 'reference'; type: string }
  | { kind: 'nullable'; inner: GoType; alias?: string }
  | {
      kind: 'array'
      numericBytes: boolean
      items: GoType
      minItems?: number
      maxItems?: number
    }
  | { kind: 'object'; fields: GoField[] }

export type GoField = {
  key: string
  name: string
  presence: ReturnType<typeof fieldPresence>
} & (
  | {
      storage: 'direct' | 'pointer'
      value: GoType
      tag: '' | ',omitempty' | ',omitzero'
    }
  | {
      storage: 'nullable'
      value: Extract<GoType, { kind: 'nullable' }>
      tag: ',omitzero'
    }
)

// omitempty is lossless only when the Go zero value means the default or is invalid.
function omitZero(target: ContractShape, value: unknown): boolean {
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

export function goTypes(
  module: ContractModule,
  lookup: (name: string) => string,
  collapseNullable: boolean
) {
  const values = new Map<ContractShape, GoType>()

  function value(shape: ContractShape): GoType {
    const known = values.get(shape)
    if (known) return known

    const type = planType(shape)
    values.set(shape, type)
    return type
  }

  function planType(shape: ContractShape): GoType {
    switch (shape.kind) {
      case 'reference': {
        const type = lookup(shape.name)
        const target = module.resolveType(shape).shape
        // Pointer aliases have no receiver for DecodeContract. Decode them at the use site.
        if (target.kind === 'nullable') {
          return { kind: 'nullable', alias: type, inner: value(target.inner) }
        }

        return { kind: 'reference', type }
      }
      case 'string':
      case 'enum':
      case 'literal':
        return { ...shape, type: 'string' }
      case 'boolean':
        return { ...shape, type: 'bool' }
      case 'integer':
        return { ...shape, type: shape.format }
      case 'number':
        return { ...shape, type: 'float64' }
      case 'nullable':
        return { kind: 'nullable', inner: value(shape.inner) }
      case 'array':
        return {
          ...shape,
          items: value(shape.items),
          numericBytes:
            shape.items.kind === 'integer' && shape.items.format === 'uint8'
        }
      case 'object':
        return { kind: 'object', fields: fields(shape.fields) }
      case 'union':
        throw new Error('Go unions must be named contracts')
    }
  }

  function field(input: ContractField, names: GoNames): GoField {
    const key = input.name
    const name = names.add(fieldName(key))
    const presence = fieldPresence(input)
    const plan = { key, name, presence }
    const type = value(input.shape)

    if (presence.kind === 'optional') {
      if (type.kind !== 'nullable') {
        return { ...plan, value: type, storage: 'pointer', tag: ',omitempty' }
      }

      if (!collapseNullable) {
        return {
          ...plan,
          value: type,
          storage: 'nullable',
          tag: ',omitzero'
        }
      }

      return { ...plan, value: type, storage: 'direct', tag: ',omitempty' }
    }

    const target = module.resolveType(input.shape).shape
    let tag: GoField['tag'] = ''

    if (presence.kind === 'defaulted') {
      if (omitZero(target, presence.value)) {
        tag = ',omitempty'
      } else if (target.kind === 'array') {
        // A nil slice selects the default, while an explicit empty list overrides it.
        tag = ',omitzero'
      }
    }

    return { ...plan, value: type, storage: 'direct', tag }
  }

  function fields(
    inputs: readonly ContractField[],
    names = new GoNames('struct fields')
  ) {
    return inputs.map(input => field(input, names))
  }

  return { value, fields }
}
