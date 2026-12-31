import {
  type ContractField,
  type ContractShape,
  fieldPresence
} from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import { enumName, quote } from './types.ts'

export function kotlinInitializers(
  module: ContractModule,
  wireName: (name: string) => string,
  ids: ReadonlySet<string>
) {
  function expression(
    shape: ContractShape,
    value: unknown,
    field: string
  ): string {
    switch (shape.kind) {
      case 'reference': {
        const name = wireName(shape.name)
        const target = module.definitions.get(shape.name)!.shape

        if (ids.has(shape.name)) return name + '(' + String(value) + ')'
        if (target.kind === 'enum' || target.kind === 'literal') {
          return name + '.' + enumName(String(value))
        }

        return expression(target, value, field)
      }

      case 'nullable':
        return value === null ? 'null' : expression(shape.inner, value, field)

      case 'string':
      case 'literal':
        return quote(String(value))

      case 'integer':
      case 'boolean':
        return String(value)

      case 'number': {
        const literal = Object.is(value, -0) ? '-0' : String(value)
        return /[.e]/i.test(literal) ? literal : literal + '.0'
      }

      case 'array': {
        if (!Array.isArray(value)) {
          throw new Error('Expected list default: ' + field)
        }

        if (!value.length) return 'emptyList()'

        const items = value.map(item => expression(shape.items, item, field))
        return 'listOf(' + items.join(', ') + ')'
      }

      default:
        throw new Error('Unsupported Kotlin default: ' + field)
    }
  }

  return (field: ContractField) => {
    const presence = fieldPresence(field)
    if (presence.kind === 'required') return undefined

    if (presence.kind === 'defaulted') {
      return expression(field.shape, presence.value, field.name)
    }

    const shape =
      field.shape.kind === 'reference'
        ? module.expanded(field.shape.name)
        : field.shape
    if (shape.kind === 'nullable') return 'null'

    throw new Error('Optional Kotlin field needs a default: ' + field.name)
  }
}
