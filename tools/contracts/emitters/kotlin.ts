import { layout } from '../model/binary.ts'
import { type ContractShape, normalizeContracts } from '../model/ir.ts'
import {
  type RawSchema,
  shape as payloadShape,
  typeName as schemaName
} from '../model/schema.ts'
import type { NodeStructure } from '../model/structure.ts'
import { children, payloadFields } from './kotlin-payload.ts'
import { definition, indent, quote, typeName } from './kotlin-types.ts'
import { lines, sourceFile } from './source.ts'

type NodeEntry = { schema: RawSchema; structure: NodeStructure }

export function kotlinContracts(
  pkg: string,
  schemas: RawSchema[],
  options: {
    nodes?: Record<string, NodeEntry>
    ids?: readonly string[]
    internal?: readonly string[]
    wireTypes?: readonly string[]
    spans?: readonly string[]
    companions?: Record<string, string>
  } = {}
) {
  const { nodes, internal = [], wireTypes = [], spans = [] } = options
  const module = normalizeContracts(schemas)
  const ids = new Set(options.ids)
  for (const name of ids) {
    const shape = module.definitions.get(name)?.shape
    if (
      shape?.kind !== 'integer' ||
      shape.min !== 0 ||
      shape.max !== 0xffffffff
    ) {
      throw new Error('Incompatible Kotlin catalog ID: ' + name)
    }
  }
  // The SDK uses one Span serializer for all source ranges. Reject contract drift
  // before dropping the generated declarations for interchangeable ranges.
  for (const name of spans) {
    const shape = module.definitions.get(name)?.shape
    if (
      shape?.kind !== 'object' ||
      shape.fields.length !== 2 ||
      !['start', 'end'].every(key =>
        shape.fields.some(
          field =>
            field.name === key &&
            field.required &&
            field.shape.kind === 'integer' &&
            field.shape.min === 0 &&
            field.shape.max === 0xffffffff
        )
      )
    ) {
      throw new Error('Incompatible Kotlin source span: ' + name)
    }
  }
  const wireName = (name: string) =>
    wireTypes.includes(name) ? 'Wire' + name : typeName(name)

  let needsScalarCount = false

  function mapped(shape: ContractShape): ContractShape {
    switch (shape.kind) {
      case 'string':
        if (shape.minLength !== undefined || shape.maxLength !== undefined) {
          needsScalarCount = true
        }
        return shape
      case 'reference':
        return {
          ...shape,
          name: spans.includes(shape.name) ? 'Span' : wireName(shape.name)
        }
      case 'array':
        return { ...shape, items: mapped(shape.items) }
      case 'nullable':
        return { ...shape, inner: mapped(shape.inner) }
      case 'object':
        return {
          ...shape,
          fields: shape.fields.map(f => ({ ...f, shape: mapped(f.shape) }))
        }
      case 'union':
        return { ...shape, variants: shape.variants.map(mapped) }
      default:
        return shape
    }
  }
  const definitions = Array.from(module.definitions, ([name, def]) => {
    if (ids.has(name)) {
      return lines(
        '@Serializable',
        '@JvmInline',
        `value class ${name}(val value: Long) {`,
        '    init {',
        '        require(value in 0..0xffffffffL)',
        '    }',
        '}'
      )
    }
    if (spans.includes(name) && !wireTypes.includes(name)) return ''
    return definition(
      wireName(name),
      mapped(def.shape),
      !!nodes && module.roots.includes(name),
      internal.includes(name) || wireTypes.includes(name),
      !nodes,
      options.companions?.[name]
    )
  })
  return sourceFile(
    lines(
      '// Generated from Rust contracts. Do not edit.',
      spans.length > 0 &&
        '@file:kotlinx.serialization.UseSerializers(SpanSerializer::class)',
      'package jp.traq.markdown.' + pkg
    ),
    lines(
      spans.length > 0 && 'import jp.traq.markdown.core.Span',
      !nodes &&
        needsScalarCount &&
        'import jp.traq.markdown.core.unicodeScalarCount',
      nodes && 'import jp.traq.markdown.core.*',
      nodes && 'import jp.traq.markdown.core.schema.*',
      ids.size > 0 && 'import kotlin.jvm.JvmInline',
      !nodes && 'import kotlinx.serialization.SerialName',
      !nodes && 'import kotlinx.serialization.Serializable'
    ),
    definitions,
    nodes &&
      Object.entries(nodes).map(([kind, { schema, structure }]) => {
        const leaf = structure.children.kind === 'leaf'
        const children = leaf
          ? ''
          : ', children: (DocumentBuilder.() -> Unit)? = null'
        return lines(
          `fun DocumentBuilder.node(span: Span, payload: ${typeName(schemaName(schema))}${children}) =`,
          `    node(${quote(kind)}, span, payload${leaf ? '' : ', children'})`
        )
      }),
    nodes &&
      lines(
        'val schema = DocumentSchema(mapOf(',
        Object.entries(nodes).map(([kind, { schema, structure }]) => {
          const arity =
            structure.children.kind === 'sequence'
              ? structure.children.arityField
              : undefined
          const shape = payloadShape(schema)
          layout(shape) // Reject fields that cannot be represented by TFMB.
          const name = typeName(schemaName(schema))
          const fields = payloadFields(shape, name)
          return lines(
            `    ${quote(kind)} to nodeDefinition<${name}>(${quote(structure.role)}, ${children(structure.children)},`,
            indent(indent(`payload = ${fields},`)),
            arity && `        arity = { it.${arity}.size },`,
            '    ),'
          )
        }),
        '))'
      )
  )
}
