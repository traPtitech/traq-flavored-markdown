import type { ResolvedField } from '../../model/schema.ts'
import { quote } from './source.ts'
import { type KotlinType, underlying } from './types.ts'

function expression(
  declared: KotlinType,
  value: unknown,
  field: string
): string {
  const type = underlying(declared)

  switch (type.kind) {
    case 'value':
      return `${type.name}(${expression(type.inner, value, field)})`
    case 'enum': {
      const entry = type.entries.find(entry => entry.key === value)
      if (!entry) throw new Error('Unknown Kotlin enum default: ' + field)
      return type.name + '.' + entry.name
    }

    case 'nullable':
      return value === null ? 'null' : expression(type.inner, value, field)
    case 'literal':
      return quote(String(value))
    case 'scalar': {
      if (type.name === 'String') return quote(String(value))
      if (type.name !== 'Double') return String(value)

      const literal = Object.is(value, -0) ? '-0' : String(value)
      return /[.e]/i.test(literal) ? literal : literal + '.0'
    }

    case 'list': {
      if (!Array.isArray(value)) {
        throw new Error('Expected list default: ' + field)
      }

      if (!value.length) return 'emptyList()'

      const items = value.map(item => expression(type.inner, item, field))
      return 'listOf(' + items.join(', ') + ')'
    }

    default:
      throw new Error('Unsupported Kotlin default: ' + field)
  }
}

export function initializer(field: ResolvedField, type: KotlinType) {
  const { presence } = field
  if (presence.kind === 'required') return undefined

  if (presence.kind === 'defaulted') {
    return expression(type, presence.value, field.name)
  }

  if (field.shape.kind === 'nullable') return expression(type, null, field.name)
  throw new Error('Optional Kotlin field needs a default: ' + field.name)
}
