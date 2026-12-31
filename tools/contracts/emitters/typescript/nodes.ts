import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sourceFile } from '../source.ts'
import { emitTypeScriptDeclarations } from './declarations.ts'
import { propertyKey } from './names.ts'
import { planTypeScript } from './plan.ts'
import { emitNodeValidators } from './validators.ts'

export function typescriptNodes(module: NodeModule) {
  for (const name of ['NodeVariant', 'DeepReadonly']) {
    if (module.definitions.has(name)) {
      throw new Error('Conflicting TypeScript node type: ' + name)
    }
  }

  const values: string[] = []
  const arrayLimits: string[] = []

  const plan = planTypeScript(module)

  for (const { name, values: choices, arrayFields } of plan.declarations) {
    if (choices) {
      values.push(
        `${quoted(name)}: Object.freeze([${choices.map(value => quoted(value)).join(', ')}] as const)`
      )
    }

    if (arrayFields?.length) {
      const fields = arrayFields.map(
        ({ name, bounds }) =>
          `${propertyKey(name)}: Object.freeze(${quoted(bounds)})`
      )
      arrayLimits.push(`${quoted(name)}: Object.freeze({${fields.join(', ')}})`)
    }
  }

  return sourceFile(
    lines(
      '// Generated from Rust contracts. Do not edit.',
      emitTypeScriptDeclarations(plan)
    ),
    `export const contractValues = Object.freeze({${values.join(', ')}});`,
    `export const arrayLimits = Object.freeze({${arrayLimits.join(', ')}});`,
    block(
      'export type NodeVariant =',
      module.nodes.length === 0
        ? 'never'
        : lines(
            module.nodes.map(
              ({ kind, schema }) =>
                ` | { kind: ${quoted(kind)}; data: ${schema.name} }`
            )
          ),
      ';'
    ),
    emitNodeValidators(module, plan)
  )
}
