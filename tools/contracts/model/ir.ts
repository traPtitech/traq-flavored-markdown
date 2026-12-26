import { isDeepStrictEqual } from 'node:util'

import { invalid } from './input.ts'

export type Direction = 'request' | 'response'

export type ScalarShape =
  | { kind: 'boolean' }
  | { kind: 'string'; minLength?: number; maxLength?: number }
  | { kind: 'number'; min: number; max: number }
  | {
      kind: 'integer'
      format: 'uint8' | 'uint16' | 'uint32'
      min: number
      max: number
    }
  | { kind: 'literal'; value: string }
  | { kind: 'enum'; values: string[] }

export type ContractField = {
  name: string
  required: boolean
  shape: ContractShape
  description?: string | undefined
  default?: unknown
}

export type ContractShape =
  | ScalarShape
  | { kind: 'reference'; name: string }
  | { kind: 'nullable'; inner: ContractShape }
  | {
      kind: 'array'
      items: ContractShape
      minItems?: number
      maxItems?: number
    }
  | { kind: 'object'; fields: ContractField[] }
  | { kind: 'union'; variants: ContractShape[]; discriminator: string }

export type ContractDefinition = {
  name: string
  description?: string | undefined
  shape: ContractShape
}

export type ResolvedSchema = ContractDefinition & {
  definitions: ContractDefinition[]
}

export type OperationSchema = ResolvedSchema & {
  directions: Direction[]
}

export type ContractModule = {
  definitions: ReadonlyMap<string, ContractDefinition>
  roots: readonly ContractDefinition[]
}

/** Declarations share one namespace within a generated file, regardless of their use sites. */
export function contractModule(
  schemas: Iterable<ResolvedSchema>
): ContractModule {
  const definitions = new Map<string, ContractDefinition>()
  const roots: ContractDefinition[] = []

  function add({ name, description, shape }: ContractDefinition) {
    const previous = definitions.get(name)

    if (previous) {
      if (
        previous.description !== description ||
        !isDeepStrictEqual(previous.shape, shape)
      ) {
        throw new Error('Conflicting contract: ' + name)
      }

      return previous
    }

    const definition = { name, description, shape }
    definitions.set(name, definition)
    return definition
  }

  for (const schema of schemas) {
    roots.push(add(schema))

    for (const definition of schema.definitions) {
      add(definition)
    }
  }

  return { definitions, roots }
}

/** Resolve the variant and its tag while retaining named payload fields. */
export function taggedVariants(
  shape: Extract<ContractShape, { kind: 'union' }>,
  definitions: ContractModule['definitions'],
  path = 'union'
): { tag: string; fields: ContractField[] }[] {
  const tags = new Set<string>()
  const tagPath = path + '.discriminator'

  function target(value: ContractShape) {
    const seen = new Set<string>()

    while (value.kind === 'reference') {
      const definition = definitions.get(value.name)
      if (!definition) invalid(path + ': unresolved reference to ' + value.name)

      if (seen.has(value.name)) {
        invalid(path + ': recursive reference to ' + value.name)
      }

      seen.add(value.name)
      value = definition.shape
    }

    return value
  }

  return shape.variants.map(variant => {
    const object = target(variant)
    if (object.kind !== 'object') invalid(tagPath)

    let tag: string | undefined
    const fields: ContractField[] = []

    for (const field of object.fields) {
      const type = target(field.shape)

      if (type.kind !== 'literal') {
        fields.push(field)
        continue
      }

      if (
        tag !== undefined ||
        !field.required ||
        field.name !== shape.discriminator
      ) {
        invalid(tagPath)
      }

      tag = type.value
    }

    if (!tag || tags.has(tag)) invalid(tagPath)

    tags.add(tag)
    return { tag, fields }
  })
}
