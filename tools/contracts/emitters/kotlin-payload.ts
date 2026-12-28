import { type Shape } from '../model/schema.ts'
import type { NodeStructure } from '../model/structure.ts'
import {
  enumName,
  indent,
  quote,
  typeName,
  variantClass
} from './kotlin-types.ts'
import { lines } from './source.ts'

export function children(rule: NodeStructure['children']): string {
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

// A single description supplies typed accessors and constructors for snapshots
// and runtime consumers. The SDK determines the order of fields in TFMB.
export function payloadFields(
  shape: Shape,
  name = shape.name && typeName(shape.name)
): string {
  const call = (fn: string, entries: string[]) =>
    lines(fn + '(', indent(lines(entries.map(entry => entry + ','))), ')')
  switch (shape.kind) {
    case 'string':
      return 'StringShape'
    case 'boolean':
      return 'BooleanShape'
    case 'integer':
      return shape.max > 2147483647 ? 'LongShape' : 'IntShape'
    case 'number':
      return 'DoubleShape'
    case 'nullable':
      return `NullableShape(${payloadFields(shape.inner)})`
    case 'array':
      return `ListShape(${payloadFields(shape.items)})`
    case 'enum':
      if (!name) throw new Error('Expected named Kotlin enum')
      return call(
        'Enumeration',
        shape.values.map(v => `${quote(v)} to ${name}.${enumName(v)}`)
      )
    case 'object': {
      if (!name) throw new Error('Expected named Kotlin payload')
      const { fields } = shape
      if (!fields.length) return `singleton(${name})`
      if (fields.length === 1 && !name.includes('.')) {
        const field = fields[0]!
        return `immutableRecord(${quote(field.name)}, ${name}::${field.name}, ${payloadFields(field.shape)}, ::${name})`
      }
      const args = fields.map(f => `${f.name} = it[${f.name}Field]`).join(', ')
      return lines(
        `record<${name}>(immutable = true) {`,
        indent(
          lines(
            fields.map(
              f =>
                `val ${f.name}Field = field(${quote(f.name)}, ${name}::${f.name}, ${payloadFields(f.shape)})`
            ),
            `construct { ${name}(${args}) }`
          )
        ),
        '}'
      )
    }
    case 'union': {
      if (!name) throw new Error('Expected named Kotlin union')

      const variants = shape.variants.map(variant => {
        if (variant.kind !== 'object') throw new Error('Expected union object')

        const tag = variant.fields.find(
          f => f.name === shape.discriminator
        )?.shape
        if (tag?.kind !== 'literal') throw new Error('Expected union tag')

        const fields = variant.fields.filter(
          f => f.name !== shape.discriminator
        )
        const branch = payloadFields(
          { kind: 'object', fields },
          name + '.' + variantClass(tag.value)
        )

        return `${quote(tag.value)} to ${branch}`
      })

      if (shape.discriminator !== 'type') {
        variants.push(`discriminator = ${quote(shape.discriminator)}`)
      }

      return call(`Choice<${name}>`, variants)
    }
    case 'literal':
      throw new Error('Unexpected literal in Kotlin payload')
  }
}
