import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sections, sourceFile } from '../source.ts'
import type { TypeScriptPlan } from './plan.ts'

export function emitContractValidators(
  plan: TypeScriptPlan,
  predicates: ReadonlySet<string> = new Set()
) {
  const validators = [...plan.validators].map(([name, { check }]) => {
    const value = predicates.has(name)
      ? '(' + check + ') as (value: unknown) => value is ' + name
      : check
    return 'const validate' + name + ' = ' + value
  })

  return sections(
    `import {recordOf,taggedUnion,string,boolean,nullable,oneOf,arrayOf} from "@traq-flavored-markdown/core/validation"`,
    validators
  )
}

export function emitNodeValidators(module: NodeModule, plan: TypeScriptPlan) {
  const names = Object.fromEntries(
    module.nodes.map(({ kind, schema }) => [schema.name, kind])
  )

  return sourceFile(
    lines(
      '// Generated from Rust node payload types. Do not edit.',
      `import { createDocumentSchema, defineNode, type DeepReadonly } from '@traq-flavored-markdown/core'`,
      emitContractValidators(plan, new Set(Object.keys(names)))
    ),
    `export const names = Object.freeze(${quoted(names)} as const)`,
    block(
      'export const definitions = Object.freeze({',
      lines(
        module.nodes.map(({ schema, structure }) => {
          const name = schema.name
          return `${name}: defineNode({ kind: names.${name}, data: validate${name}, structure: ${quoted(structure)} }),`
        })
      ),
      '})'
    ),
    'export const schema = createDocumentSchema<NodeVariant>({ definitions: Object.values(definitions) })',
    lines(
      '// Check this payload only; children can still contain unknown nodes.',
      block(
        'export function isKnownNode<T extends {kind: string; data: unknown}>(node: T): node is T & DeepReadonly<NodeVariant> {',
        'return schema.isKnownNode(node)'
      )
    )
  )
}
