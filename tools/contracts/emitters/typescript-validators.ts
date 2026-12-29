import {
  type ContractModule,
  type ContractShape,
  type ResolvedSchema,
  contractModule
} from '../model/ir.ts'
import { quoted as q } from '../model/schema.ts'
import type { NodeStructure } from '../model/structure.ts'
import { block, lines, sections, sourceFile } from './source.ts'

function validator(s: ContractShape): string {
  if (s.kind === 'reference') return `validate${s.name}`

  if (s.kind === 'string') {
    if (s.minLength === undefined && s.maxLength === undefined) return 'string'

    const bounds = [
      ...(s.minLength !== undefined ? [`length >= ${s.minLength}`] : []),
      ...(s.maxLength !== undefined ? [`length <= ${s.maxLength}`] : [])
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

  if (s.kind === 'boolean') return s.kind

  if (s.kind === 'integer') {
    return `(value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= ${s.min} && value <= ${s.max}`
  }

  if (s.kind === 'number') {
    return `(value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= ${s.min} && value <= ${s.max}`
  }

  if (s.kind === 'enum') {
    return 'oneOf(' + s.values.map(v => q(v)).join(',') + ')'
  }

  if (s.kind === 'literal') return 'oneOf(' + q(s.value) + ')'

  if (s.kind === 'union') {
    return (
      '(value: unknown) => [' +
      s.variants.map(validator).join(',') +
      '].filter(check => check(value)).length === 1'
    )
  }

  if (s.kind === 'nullable') return 'nullable(' + validator(s.inner) + ')'

  if (s.kind === 'array') {
    const args = [validator(s.items)]

    if (s.minItems !== undefined || s.maxItems !== undefined) {
      args.push(String(s.minItems ?? 0))
    }

    if (s.maxItems !== undefined) args.push(String(s.maxItems))
    return `arrayOf(${args.join(', ')})`
  }

  if (s.kind === 'object') {
    const fields = (required: boolean) =>
      '{' +
      s.fields
        .filter(f => f.required === required)
        .map(({ name, shape }) => {
          // A literal __proto__ key would set the validator record's prototype.
          const key = name === '__proto__' ? `[${q(name)}]` : q(name)
          return `${key}:${validator(shape)}`
        })
        .join(',') +
      '}'

    return (
      '(value: unknown) => fields(value,' +
      fields(true) +
      ',' +
      fields(false) +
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
  return sections(
    `import {fields,string,boolean,nullable,oneOf,arrayOf} from ${q(fieldsImport)}`,
    [...module.definitions.values()].map(definition =>
      block(
        `function validate${definition.name}(value: unknown): ${predicates.has(definition.name) ? 'value is ' + definition.name : 'boolean'} {`,
        `return (${validator(definition.shape)})(value)`
      )
    )
  )
}

export function emitTypeScriptValidators(
  entries: [string, ResolvedSchema][],
  fieldsImport = '../fields.js',
  definitionImport = '@traq-flavored-markdown/core',
  structures: Readonly<Record<string, NodeStructure | undefined>> = {}
) {
  const used = new Set()
  const module = contractModule(entries.map(([, schema]) => schema))

  for (const [, schema] of entries) {
    const name = schema.name.toLowerCase()
    if (used.has(name)) {
      throw new Error('Duplicate generated payload type: ' + name)
    }

    used.add(name)
  }

  const names = Object.fromEntries(
    entries.map(([name, schema]) => [schema.name, name])
  )
  return sourceFile(
    lines(
      '// Generated from Rust node payload types. Do not edit.',
      `import { createDocumentSchema, defineNode, type DeepReadonly } from ${q(definitionImport)}`,
      emitContractValidators(module, fieldsImport, new Set(Object.keys(names)))
    ),
    `export const names = Object.freeze(${q(names)} as const)`,
    block(
      'export const definitions = Object.freeze({',
      lines(
        entries.map(([key, schema]) => {
          const name = schema.name
          return `${name}: defineNode({ kind: names.${name}, data: validate${schema.name}${structures[key] ? ', structure: ' + q(structures[key]) : ''} }),`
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
