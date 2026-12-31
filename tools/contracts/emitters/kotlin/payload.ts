import type { NodeStructure } from '../../model/structure.ts'
import { lines } from '../source.ts'
import type { KotlinPlan } from './plan.ts'
import { indent, quote } from './source.ts'
import { type KotlinField, type KotlinType, underlying } from './types.ts'

type KotlinNode = NonNullable<KotlinPlan['nodes']>[number]

function children(rule: NodeStructure['children']): string {
  const list = (values: string[]) => `listOf(${values.map(quote).join(', ')})`
  switch (rule.kind) {
    case 'any':
      return 'Children.Any'
    case 'leaf':
      return 'Children.Leaf'
    case 'roles':
      return `Children.Roles(${list(rule.roles)}, ${rule.nonempty})`
    case 'types':
      return `Children.Types(${list(rule.types)}, ${rule.nonempty})`
    case 'sequence':
      return `Children.Sequence(${list(rule.prefix)}, ${quote(rule.rest)})`
  }
}

function record(name: string, fields: KotlinField[]): string {
  if (!fields.length) return `singleton(${name})`

  if (fields.length === 1 && !name.includes('.')) {
    const field = fields[0]!
    return `immutableRecord(${quote(field.key)}, ${name}::${field.name}, ${payloadFields(field.type)}, ::${name})`
  }

  const args = fields
    .map(field => `${field.name} = it[${field.key}Field]`)
    .join(', ')

  return lines(
    `record<${name}>(immutable = true) {`,
    indent(
      lines(
        fields.map(
          field =>
            `val ${field.key}Field = field(${quote(field.key)}, ${name}::${field.name}, ${payloadFields(field.type)})`
        ),
        `construct { ${name}(${args}) }`
      )
    ),
    '}'
  )
}

function payloadFields(type: KotlinType): string {
  const call = (fn: string, entries: string[]) =>
    lines(fn + '(', indent(lines(entries.map(entry => entry + ','))), ')')

  const shape = underlying(type)
  const { name } = shape

  switch (shape.kind) {
    case 'scalar':
      return name + 'Shape'
    case 'nullable':
      return `NullableShape(${payloadFields(shape.inner)})`
    case 'list':
      return `SnapshotListShape(${payloadFields(shape.inner)})`
    case 'enum':
      if (shape.literal) throw new Error('Unexpected literal in Kotlin payload')

      return call(
        'Enumeration',
        shape.entries.map(
          entry => `${quote(entry.key)} to ${name}.${entry.name}`
        )
      )
    case 'record':
      return record(name, shape.fields)
    case 'union': {
      const variants = shape.variants.map(variant => {
        const branch = record(name + '.' + variant.name, variant.fields)
        return `${quote(variant.tag)} to ${branch}`
      })

      if (shape.discriminator !== 'type') {
        variants.push(`discriminator = ${quote(shape.discriminator)}`)
      }

      return call(`Choice<${name}>`, variants)
    }
    case 'literal':
    case 'span':
    case 'value':
      throw new Error('Unexpected ' + shape.kind + ' in Kotlin payload')
  }
}

export function nodeBuilder({ kind, name, structure }: KotlinNode) {
  const leaf = structure.children.kind === 'leaf'
  const children = leaf
    ? ''
    : ', children: (DocumentBuilder.() -> Unit)? = null'

  return lines(
    `fun DocumentBuilder.node(span: Span, payload: ${name}${children}) =`,
    `    node(${quote(kind)}, span, payload${leaf ? '' : ', children'})`
  )
}

export function nodeSchema({
  kind,
  name,
  structure,
  record,
  arity
}: KotlinNode) {
  return lines(
    `    ${quote(kind)} to nodeDefinition<${name}>(${quote(structure.role)}, ${children(structure.children)},`,
    indent(indent(`payload = ${payloadFields(record)},`)),
    structure.parents &&
      `        parents = listOf(${structure.parents.map(quote).join(', ')}),`,
    arity && `        arity = { it.${arity}.size },`,
    '    ),'
  )
}
