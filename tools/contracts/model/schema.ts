import { validateDefault } from './defaults.ts'
import { invalid } from './input.ts'
import {
  type ContractDefinition,
  type ContractField,
  type ContractShape,
  type ResolvedSchema,
  type ScalarShape,
  fieldPresence
} from './ir.ts'

export type ResolvedField = {
  name: string
  presence: ReturnType<typeof fieldPresence>
  shape: Shape
}

type ObjectShape = { kind: 'object'; fields: ResolvedField[] }
type Union = Extract<ContractShape, { kind: 'union' }>

type TaggedVariant = {
  tag: string
  fields: ContractField[]
  shape: ContractShape
}

type DirectShape = Exclude<ContractShape, { kind: 'reference' }>
type TypeTarget = { name?: string; shape: DirectShape }

export type Shape = (
  | ScalarShape
  | { kind: 'nullable'; inner: Shape }
  | { kind: 'array'; items: Shape; minItems?: number; maxItems?: number }
  | ObjectShape
  | {
      kind: 'union'
      variants: { tag: string; object: ObjectShape; fields: ResolvedField[] }[]
      discriminator: string
    }
) & { name?: string }

interface Resolution {
  definition: ContractDefinition
  target: TypeTarget
  shape: Shape
  named: Shape
}

/** Resolve aliases once while keeping the original declarations for named host types. */
export function resolveDeclarations(
  definitions: ReadonlyMap<string, ContractDefinition>,
  path?: string
) {
  const resolved = new Map<string, Resolution>()
  const fields = new Map<ContractField, ResolvedField>()
  const unions = new Map<Union, TaggedVariant[]>()
  const active = new Set<string>()

  function follow(name: string, at: string): Resolution {
    const known = resolved.get(name)
    if (known) return known

    const definition = definitions.get(name)
    if (!definition) invalid(at + ': unresolved reference to ' + name)
    if (active.has(name)) invalid(at + ': recursive reference to ' + name)

    active.add(name)
    const { shape, target } = resolve(definition.shape, at, name)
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

  function resolve(
    raw: ContractShape,
    at: string,
    name?: string
  ): { shape: Shape; target: TypeTarget } {
    if (raw.kind !== 'reference') {
      const target = name === undefined ? { shape: raw } : { name, shape: raw }
      return { shape: expand(raw, at), target }
    }

    const { named, target } = follow(raw.name, at)
    return { shape: named, target }
  }

  function expandUnion(union: Union, at: string): Shape {
    const tagPath = at + '.discriminator'
    const tags = new Set<string>()
    const branches: TaggedVariant[] = []

    const variants = union.variants.map(shape => {
      const { shape: object, target } = resolve(shape, at)
      const source = target.shape
      if (object.kind !== 'object' || source.kind !== 'object') {
        invalid(tagPath)
      }

      const literals = object.fields.filter(
        field => field.shape.kind === 'literal'
      )
      const field = literals[0]
      if (
        literals.length !== 1 ||
        field?.presence.kind !== 'required' ||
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

  function expand(shape: DirectShape, at: string): Shape {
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

            const result = {
              name: field.name,
              presence: fieldPresence(field),
              shape: resolved
            }

            fields.set(field, result)
            return result
          })
        }
      case 'union':
        return expandUnion(shape, at)
      default:
        return shape
    }
  }

  for (const name of definitions.keys()) follow(name, path ?? name)

  const lookup = (name: string) =>
    resolved.get(name) ?? invalid('Unknown contract: ' + name)

  return {
    /** Follow the alias chain, preserving references inside the target declaration. */
    resolveType(shape: ContractShape): TypeTarget {
      return shape.kind === 'reference' ? lookup(shape.name).target : { shape }
    },
    dependencyOrder: [...resolved.values()].map(result => result.definition),
    expanded(name: string) {
      return lookup(name).shape
    },
    field(input: ContractField): ResolvedField {
      return (
        fields.get(input) ?? invalid('Unknown contract field: ' + input.name)
      )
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
