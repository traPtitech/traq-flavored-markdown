import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sourceFile } from '../source.ts'
import { emitTypeScriptDeclarations } from './declarations.ts'
import { propertyKey } from './names.ts'
import { emitNodeValidators } from './validators.ts'

export function typescriptNodes(module: NodeModule) {
  for (const name of ['NodeVariant', 'DeepReadonly']) {
    if (module.definitions.has(name)) {
      throw new Error('Conflicting TypeScript node type: ' + name)
    }
  }

  const values: string[] = []
  const arrayLimits: string[] = []

  for (const [name, contract] of module.definitions) {
    const { shape } = module.resolveType(contract.shape)

    if (shape.kind === 'enum') {
      values.push(
        `${quoted(name)}: Object.freeze([${shape.values.map(value => quoted(value)).join(', ')}] as const)`
      )
    }

    if (shape.kind === 'object') {
      const fields = shape.fields.flatMap(field => {
        const { shape } = module.resolveType(field.shape)
        if (
          shape.kind !== 'array' ||
          (shape.minItems === undefined && shape.maxItems === undefined)
        ) {
          return []
        }

        return [
          `${propertyKey(field.name)}: Object.freeze(${JSON.stringify({ minItems: shape.minItems, maxItems: shape.maxItems })})`
        ]
      })

      if (fields.length) {
        arrayLimits.push(
          `${quoted(name)}: Object.freeze({${fields.join(', ')}})`
        )
      }
    }
  }

  return sourceFile(
    lines(
      '// Generated from Rust contracts. Do not edit.',
      emitTypeScriptDeclarations(module)
    ),
    `export const contractValues = Object.freeze({${values.join(', ')}});`,
    `export const arrayLimits = Object.freeze({${arrayLimits.join(', ')}});`,
    block(
      'export type NodeVariant =',
      lines(
        module.nodes.map(
          ({ kind, schema }) =>
            ` | { kind: ${quoted(kind)}; data: ${schema.name} }`
        )
      ),
      ';'
    ),
    emitNodeValidators(module)
  )
}
