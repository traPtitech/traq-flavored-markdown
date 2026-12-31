import { validateDefault } from './defaults.ts'
import { invalid } from './input.ts'
import type {
  ContractDefinition,
  ContractField,
  ContractShape,
  ResolvedSchema,
  ScalarShape
} from './ir.ts'

type FieldShape = Omit<ContractField, 'shape'> & { shape: Shape }
type ObjectShape = { kind: 'object'; fields: FieldShape[] }
type Union = Extract<ContractShape, { kind: 'union' }>

export type VariantFields = {
  tag: string
  fields: ContractField[]
}

type TaggedVariant = VariantFields & {
  shape: ContractShape
}

export type Shape = (
  | ScalarShape
  | { kind: 'nullable'; inner: Shape }
  | { kind: 'array'; items: Shape; minItems?: number; maxItems?: number }
  | ObjectShape
  | {
      kind: 'union'
      variants: { tag: string; object: ObjectShape; fields: FieldShape[] }[]
      discriminator: string
    }
) & { name?: string }

interface Resolution {
  definition: ContractDefinition
  target: Exclude<ContractShape, { kind: 'reference' }>
  shape: Shape
  named: Shape
}

/** Resolve aliases once while keeping the original declarations for named host types. */
export function resolveDeclarations(
  definitions: ReadonlyMap<string, ContractDefinition>,
  path?: string
) {
  const resolved = new Map<string, Resolution>()
  const unions = new Map<Union, TaggedVariant[]>()
  const active = new Set<string>()

  function follow(name: string, at: string): Resolution {
    const known = resolved.get(name)
    if (known) return known

    const definition = definitions.get(name)
    if (!definition) invalid(at + ': unresolved reference to ' + name)
    if (active.has(name)) invalid(at + ': recursive reference to ' + name)

    active.add(name)
    const raw = definition.shape
    const { shape, target } = resolve(raw, at)
    active.delete(name)

    const result: Resolution = {
      definition,
      target,
      shape,
      named: { ...shape, name }
    }
    resolved.set(name, result)
    return result
  }

  function resolve(raw: ContractShape, at: string) {
    if (raw.kind !== 'reference') return { shape: expand(raw, at), target: raw }

    const { named, target } = follow(raw.name, at)
    return { shape: named, target }
  }

  function expandUnion(union: Union, at: string): Shape {
    const tagPath = at + '.discriminator'
    const tags = new Set<string>()
    const branches: TaggedVariant[] = []

    const variants = union.variants.map(shape => {
      const { shape: object, target: source } = resolve(shape, at)
      if (object.kind !== 'object' || source.kind !== 'object') {
        invalid(tagPath)
      }

      const literals = object.fields.filter(
        field => field.shape.kind === 'literal'
      )
      const field = literals[0]
      if (
        literals.length !== 1 ||
        !field?.required ||
        field.name !== union.discriminator ||
        field.shape.kind !== 'literal'
      ) {
        invalid(tagPath)
      }

      const tag = field.shape.value
      if (!tag || tags.has(tag)) invalid(tagPath)
      tags.add(tag)

      const payload = (field: { name: string }) =>
        field.name !== union.discriminator
      branches.push({ tag, shape, fields: source.fields.filter(payload) })
      return { tag, object, fields: object.fields.filter(payload) }
    })

    unions.set(union, branches)
    return { ...union, variants }
  }

  function expand(shape: Resolution['target'], at: string): Shape {
    switch (shape.kind) {
      case 'nullable':
        return { ...shape, inner: resolve(shape.inner, at).shape }
      case 'array':
        return { ...shape, items: resolve(shape.items, at).shape }
      case 'object':
        return {
          ...shape,
          fields: shape.fields.map(field => {
            const fieldPath = at + '.' + field.name
            const resolved = resolve(field.shape, fieldPath).shape

            if (Object.hasOwn(field, 'default')) {
              validateDefault(resolved, field.default, fieldPath + '.default')
            }

            return { ...field, shape: resolved }
          })
        }
      case 'union':
        return expandUnion(shape, at)
      default:
        return shape
    }
  }

  for (const name of definitions.keys()) follow(name, path ?? name)

  return {
    dependencyOrder: [...resolved.values()].map(result => result.definition),
    expanded(name: string) {
      return resolved.get(name)?.shape ?? invalid('Unknown contract: ' + name)
    },
    variants(union: Union): readonly TaggedVariant[] {
      return (
        unions.get(union) ?? invalid('Unknown union: ' + union.discriminator)
      )
    }
  }
}

/** The root is visited first. Only its dependencies precede it in postorder. */
export function inspectSchema(schema: ResolvedSchema, path = schema.name) {
  const local = new Map(
    [schema, ...schema.definitions].map(def => [def.name, def])
  )

  if (local.size !== schema.definitions.length + 1) {
    invalid(path + '.definitions')
  }

  const resolution = resolveDeclarations(local, path)
  const referenced: string[] = []

  for (const definition of resolution.dependencyOrder) {
    if (definition.name === schema.name) break
    referenced.push(definition.name)
  }

  return { root: resolution.expanded(schema.name), referenced }
}

export function expandSchema(schema: ResolvedSchema): Shape {
  return inspectSchema(schema).root
}
