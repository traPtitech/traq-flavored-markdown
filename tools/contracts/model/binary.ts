import { isDeepStrictEqual } from 'node:util'

import { invalid } from './input.ts'
import type { ResolvedSchema } from './ir.ts'
import { type Shape, expandSchema } from './schema.ts'

export type Layout =
  | 'string'
  | 'boolean'
  | 'uint'
  | 'float'
  | { nullable: Layout }
  | { array: Layout }
  | { object: readonly (readonly [string, Layout])[] }
  | { choice: readonly Layout[] }
  | { literal: string }
  | { variants: readonly string[] }

export type PayloadLayout = readonly (readonly [kind: string, layout: Layout])[]

export function layout(value: Shape): Layout {
  switch (value.kind) {
    case 'string':
    case 'boolean':
      return value.kind

    case 'integer':
      if (value.min < 0 || value.max > 0xffffffff) {
        throw new Error('Binary AST integers must fit u32')
      }

      return 'uint'

    case 'number':
      return 'float'

    case 'literal':
      return { literal: value.value }

    case 'enum':
      return { variants: [...value.values].sort() }

    case 'nullable':
      return { nullable: layout(value.inner) }

    case 'array':
      return { array: layout(value.items) }

    case 'object': {
      const fields = [...value.fields].sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      )

      return {
        object: fields.map(field => {
          if (!field.required) {
            throw new Error('Optional binary field: ' + field.name)
          }

          return [field.name, layout(field.shape)]
        })
      }
    }

    case 'union': {
      const variants = value.variants.map(variant => {
        const tag =
          variant.kind === 'object' &&
          variant.fields.find(field => field.name === value.discriminator)
            ?.shape

        if (!tag || tag.kind !== 'literal') {
          throw new Error('Binary union needs a literal discriminator')
        }

        return { tag: tag.value, layout: layout(variant) }
      })

      return {
        choice: variants
          .sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
          .map(v => v.layout)
      }
    }
  }
}

/** Check that host codecs can use the exact kind IDs and fields exported by Rust. */
export function parsePayloadLayout(
  value: unknown,
  nodes: Record<string, { schema: ResolvedSchema }>
): PayloadLayout {
  const names = Object.keys(nodes).sort()

  if (
    !Array.isArray(value) ||
    value.length !== names.length ||
    names.length > 65536
  ) {
    invalid('$.payloadLayout')
  }

  for (const [id, name] of names.entries()) {
    const expected = layout(expandSchema(nodes[name]!.schema))

    if (!isDeepStrictEqual(value[id], [name, expected])) {
      invalid('$.payloadLayout[' + id + ']')
    }
  }

  return value as PayloadLayout
}
