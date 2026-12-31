import type { ContractShape } from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import type { NodeModule } from '../../model/nodes.ts'
import { block, lines, quoted, sections, sourceFile } from '../source.ts'

function expression(shape: ContractShape, module: ContractModule): string {
  const validator = (nested: ContractShape) => expression(nested, module)

  if (shape.kind === 'reference') return 'validate' + shape.name

  if (shape.kind === 'string') {
    if (shape.minLength === undefined && shape.maxLength === undefined) {
      return 'string'
    }

    const bounds = [
      ...(shape.minLength !== undefined
        ? [`length >= ${shape.minLength}`]
        : []),
      ...(shape.maxLength !== undefined ? [`length <= ${shape.maxLength}`] : [])
    ]

    return block(
      '(value: unknown) => {',
      sections(
        'if (!string(value)) return false;',
        'let length = 0;',
        block(
          'for (const scalar of value) {',
          sections(
            lines(
              'const point = scalar.codePointAt(0)!;',
              'if (point >= 0xd800 && point <= 0xdfff) return false;'
            ),
            'length++;'
          )
        ),
        `return ${bounds.join(' && ')};`
      )
    )
  }

  if (shape.kind === 'boolean') return shape.kind

  if (shape.kind === 'integer') {
    return `(value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= ${shape.min} && value <= ${shape.max}`
  }

  if (shape.kind === 'number') {
    return `(value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= ${shape.min} && value <= ${shape.max}`
  }

  if (shape.kind === 'enum') {
    return 'oneOf(' + shape.values.map(value => quoted(value)).join(',') + ')'
  }

  if (shape.kind === 'literal') return 'oneOf(' + quoted(shape.value) + ')'

  if (shape.kind === 'union') {
    const variants = module
      .variants(shape)
      .map(({ tag, shape: branch }) => `[${quoted(tag)},${validator(branch)}]`)

    return `taggedUnion(${quoted(shape.discriminator)},[${variants.join(',')}])`
  }

  if (shape.kind === 'nullable') {
    return `nullable(${validator(shape.inner)})`
  }

  if (shape.kind === 'array') {
    const args = [validator(shape.items)]

    if (shape.minItems !== undefined || shape.maxItems !== undefined) {
      args.push(String(shape.minItems ?? 0))
    }

    if (shape.maxItems !== undefined) args.push(String(shape.maxItems))
    return `arrayOf(${args.join(', ')})`
  }

  if (shape.kind === 'object') {
    const fields = (required: boolean) =>
      '{' +
      shape.fields
        .filter(field => field.required === required)
        .map(({ name, shape: field }) => {
          // A literal __proto__ key would set the validator record's prototype.
          const key = name === '__proto__' ? `[${quoted(name)}]` : quoted(name)
          return `${key}:${validator(field)}`
        })
        .join(',') +
      '}'

    const optional = fields(false)
    return (
      'recordOf(' +
      fields(true) +
      (optional === '{}' ? '' : ',' + optional) +
      ')'
    )
  }

  throw new Error('Unsupported validator')
}

export function emitContractValidators(
  module: ContractModule,
  fieldsImport: string,
  predicates: ReadonlySet<string> = new Set()
) {
  const validators = module.dependencyOrder.map(({ name, shape }) => {
    const check = expression(shape, module)
    const value = predicates.has(name)
      ? '(' + check + ') as (value: unknown) => value is ' + name
      : check
    return 'const validate' + name + ' = ' + value
  })

  return sections(
    `import {recordOf,taggedUnion,string,boolean,nullable,oneOf,arrayOf} from ${quoted(fieldsImport)}`,
    validators
  )
}

export function emitNodeValidators(module: NodeModule) {
  const names = Object.fromEntries(
    module.nodes.map(({ kind, schema }) => [schema.name, kind])
  )

  return sourceFile(
    lines(
      '// Generated from Rust node payload types. Do not edit.',
      `import { createDocumentSchema, defineNode, type DeepReadonly } from '@traq-flavored-markdown/core'`,
      emitContractValidators(
        module,
        '@traq-flavored-markdown/core/validation',
        new Set(Object.keys(names))
      )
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
