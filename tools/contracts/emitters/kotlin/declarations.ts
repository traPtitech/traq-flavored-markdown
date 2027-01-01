import { lines, sections } from '../source.ts'
import { indent, quote } from './source.ts'
import type { KotlinDeclaration, KotlinField } from './types.ts'

function parameter(field: KotlinField) {
  const declaration = `val ${field.name}: ${field.type.name}`
  return field.initializer === undefined
    ? declaration
    : declaration + ' = ' + field.initializer
}

function dataClass(
  name: string,
  fields: KotlinField[],
  parent = '',
  companion?: string,
  overrides = new Set<string>()
) {
  const suffix = parent ? ' : ' + parent : ''
  if (!fields.length) return 'data object ' + name + suffix
  const declaration = lines(
    'data class ' + name + '(',
    indent(
      fields
        .map(
          field =>
            (overrides.has(field.name) ? 'override ' : '') +
            parameter(field) +
            ','
        )
        .join('\n')
    ),
    ')' + suffix
  )

  const checks = fields.flatMap(field => field.checks)
  if (!checks.length && !companion) return declaration
  return lines(
    declaration + ' {',
    indent(
      sections(
        checks.length > 0 && lines('init {', indent(lines(checks)), '}'),
        companion && lines('companion object {', indent(companion), '}')
      )
    ),
    '}'
  )
}

export function definition(
  declaration: KotlinDeclaration,
  serializable: boolean
): string {
  const { name, internal } = declaration
  const visibility = internal ? 'internal ' : ''
  const annotation = serializable && '@Serializable'

  switch (declaration.kind) {
    case 'value':
      return lines(
        annotation,
        '@JvmInline',
        `${visibility}value class ${name}(val value: ${declaration.inner.name}) {`,
        '    init {',
        indent(indent(lines(declaration.checks))),
        '    }',
        '}'
      )
    case 'alias':
      return `${visibility}typealias ${name} = ${declaration.target.name}`
    case 'record':
      return lines(
        annotation,
        visibility +
          dataClass(
            name,
            declaration.fields,
            declaration.payload ? 'Payload' : '',
            declaration.companion
          )
      )
    case 'enum':
      return lines(
        annotation,
        `${visibility}enum class ${name} {`,
        declaration.entries.map(entry =>
          serializable
            ? `    @SerialName(${quote(entry.key)}) ${entry.name},`
            : `    ${entry.name},`
        ),
        '}'
      )

    case 'union': {
      const { shared, discriminator, variants } = declaration
      const overrides = new Set(shared.map(field => field.name))
      const branches = variants.map(variant =>
        lines(
          annotation,
          serializable && `@SerialName(${quote(variant.tag)})`,
          dataClass(variant.name, variant.fields, name, undefined, overrides)
        )
      )

      return lines(
        annotation,
        serializable &&
          discriminator !== 'type' &&
          lines(
            '@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)',
            `@kotlinx.serialization.json.JsonClassDiscriminator(${quote(discriminator)})`
          ),
        `${visibility}sealed interface ${name} {`,
        indent(sections(lines(shared.map(parameter)), branches)),
        '}'
      )
    }
  }
}
