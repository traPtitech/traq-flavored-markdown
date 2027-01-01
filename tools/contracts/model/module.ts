import { isDeepStrictEqual } from 'node:util'

import type { ContractDefinition, ResolvedSchema } from './ir.ts'
import { resolveDeclarations } from './schema.ts'

export type ContractModule = ReturnType<typeof resolveDeclarations> & {
  definitions: ReadonlyMap<string, ContractDefinition>
  roots: readonly ContractDefinition[]
}

/** Declarations share one namespace within a generated file, regardless of their use sites. */
export function contractModule(
  schemas: Iterable<ResolvedSchema>
): ContractModule {
  const definitions = new Map<string, ContractDefinition>()
  const roots = new Set<ContractDefinition>()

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
    roots.add(add(schema))

    for (const definition of schema.definitions) {
      add(definition)
    }
  }

  return { definitions, roots: [...roots], ...resolveDeclarations(definitions) }
}
