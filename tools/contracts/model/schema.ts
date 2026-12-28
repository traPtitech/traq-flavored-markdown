import { invalid } from './input.ts'
import {
  type ContractField,
  type ContractShape,
  type ResolvedSchema,
  type ScalarShape,
  taggedVariants
} from './ir.ts'

type FieldShape = Omit<ContractField, 'shape'> & { shape: Shape }

export type Shape = (
  | ScalarShape
  | { kind: 'nullable'; inner: Shape }
  | { kind: 'array'; items: Shape; minItems?: number; maxItems?: number }
  | { kind: 'object'; fields: FieldShape[] }
  | { kind: 'union'; variants: Shape[]; discriminator: string }
) & { name?: string }

/** Track references from the root separately from declarations checked for generation. */
export function inspectSchema(schema: ResolvedSchema, path = schema.name) {
  const local = new Map(schema.definitions.map(def => [def.name, def]))

  if (local.size !== schema.definitions.length || local.has(schema.name)) {
    invalid(path + '.definitions')
  }

  const resolved = new Map<string, Shape>()
  const active = new Set<string>()

  function follow(name: string): Shape {
    const known = resolved.get(name)
    if (known) return known

    const target = local.get(name)
    if (!target) invalid(path + ': unresolved reference to ' + name)
    if (active.has(name)) invalid(path + ': recursive reference to ' + name)

    active.add(name)
    const shape = { ...expand(target.shape), name }
    active.delete(name)
    resolved.set(name, shape)
    return shape
  }

  function expand(shape: ContractShape): Shape {
    switch (shape.kind) {
      case 'reference':
        return follow(shape.name)
      case 'nullable':
        return { ...shape, inner: expand(shape.inner) }
      case 'array':
        return { ...shape, items: expand(shape.items) }
      case 'object':
        return {
          ...shape,
          fields: shape.fields.map(field => ({
            ...field,
            shape: expand(field.shape)
          }))
        }
      case 'union': {
        taggedVariants(shape, local, path)

        return { ...shape, variants: shape.variants.map(expand) }
      }
      default:
        return shape
    }
  }

  const root = expand(schema.shape)
  const referenced = [...resolved.keys()]

  // Unused declarations can name a definition folded into the root.
  local.set(schema.name, schema)
  resolved.set(schema.name, root)

  for (const name of local.keys()) follow(name)

  return { root, referenced }
}

export function expandSchema(schema: ResolvedSchema): Shape {
  return inspectSchema(schema).root
}

export const quoted = JSON.stringify
