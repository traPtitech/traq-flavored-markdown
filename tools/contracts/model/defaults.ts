import { invalid, record } from './input.ts'
import type { Shape } from './schema.ts'

function within(value: number, min = 0, max = Infinity) {
  return value >= min && value <= max
}

/** Check the effective wire type after resolving aliases and union discriminators. */
export function validateDefault(
  shape: Shape,
  value: unknown,
  path: string
): void {
  switch (shape.kind) {
    case 'boolean':
      if (typeof value !== 'boolean') invalid(path)
      return

    case 'string':
      if (typeof value !== 'string' || !value.isWellFormed()) invalid(path)
      if (!within([...value].length, shape.minLength, shape.maxLength)) {
        invalid(path)
      }

      return

    case 'integer':
    case 'number':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (shape.kind === 'integer' && !Number.isInteger(value)) ||
        !within(value, shape.min, shape.max)
      ) {
        invalid(path)
      }

      return

    case 'literal':
      if (value !== shape.value) invalid(path)
      return

    case 'enum':
      if (typeof value !== 'string' || !shape.values.includes(value)) {
        invalid(path)
      }

      return

    case 'nullable':
      if (value !== null) validateDefault(shape.inner, value, path)
      return

    case 'array':
      if (
        !Array.isArray(value) ||
        !within(value.length, shape.minItems, shape.maxItems)
      ) {
        invalid(path)
      }

      for (const [index, item] of value.entries()) {
        validateDefault(shape.items, item, path + '[' + index + ']')
      }

      return

    case 'object': {
      const input = record(value, path)
      const remaining = new Set(Object.keys(input))

      for (const field of shape.fields) {
        const at = path + '.' + field.name
        if (remaining.delete(field.name)) {
          validateDefault(field.shape, input[field.name], at)
        } else if (field.presence.kind === 'required') {
          invalid(at)
        }
      }

      for (const name of remaining) invalid(path + '.' + name)
      return
    }

    case 'union': {
      const tag = record(value, path)[shape.discriminator]
      const variant = shape.variants.find(branch => branch.tag === tag)
      if (!variant) invalid(path + '.' + shape.discriminator)

      validateDefault(variant.object, value, path)
    }
  }
}
