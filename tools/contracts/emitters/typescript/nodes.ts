import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sections, sourceFile } from '../source.ts'
import { emitTypeScriptDeclarations } from './declarations.ts'
import { emitNodeValidators } from './validators.ts'

export function typescriptNodes(module: NodeModule) {
  const types = emitTypeScriptDeclarations(module)
  const values: string[] = []
  const arrayLimits: string[] = []

  for (const [name, contract] of module.definitions) {
    if (contract.shape.kind === 'enum') {
      values.push(
        `${quoted(name)}: Object.freeze([${contract.shape.values.map(value => quoted(value)).join(', ')}] as const)`
      )
    }

    if (contract.shape.kind === 'object') {
      const fields = contract.shape.fields.flatMap(field => {
        const shape = field.shape
        if (
          shape.kind !== 'array' ||
          (shape.minItems === undefined && shape.maxItems === undefined)
        ) {
          return []
        }

        return [
          `${quoted(field.name)}: Object.freeze(${JSON.stringify({ minItems: shape.minItems, maxItems: shape.maxItems })})`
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
      sections([...types.values()])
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
