import type { NodeModule } from '../model/nodes.ts'
import { quoted as q } from '../model/schema.ts'
import { block, lines, sections, sourceFile } from './source.ts'
import { emitNodeValidators } from './typescript-validators.ts'
import { emitTypeScriptDeclarations } from './typescript.ts'

export function typescriptNodes(module: NodeModule) {
  const types = emitTypeScriptDeclarations(module)
  const values: string[] = []
  const arrayLimits: string[] = []

  for (const [name, contract] of module.definitions) {
    if (contract.shape.kind === 'enum') {
      values.push(
        `${q(name)}: Object.freeze([${contract.shape.values.map(value => q(value)).join(', ')}] as const)`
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
          `${q(field.name)}: Object.freeze(${JSON.stringify({ minItems: shape.minItems, maxItems: shape.maxItems })})`
        ]
      })

      if (fields.length) {
        arrayLimits.push(`${q(name)}: Object.freeze({${fields.join(', ')}})`)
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
          ({ kind, schema }) => ` | { kind: ${q(kind)}; data: ${schema.name} }`
        )
      ),
      ';'
    ),
    emitNodeValidators(module)
  )
}
