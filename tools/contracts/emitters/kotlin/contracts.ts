import { type ContractField, type ContractShape } from '../../model/ir.ts'
import { type ContractModule } from '../../model/module.ts'
import type { NodeModule } from '../../model/nodes.ts'
import { lines, sourceFile } from '../source.ts'
import { kotlinInitializers } from './defaults.ts'
import {
  checkKotlinNames,
  kotlinIdentifier,
  packageName,
  typeName
} from './names.ts'
import { children, payloadFields } from './payload.ts'
import {
  type KotlinField,
  type KotlinShape,
  definition,
  indent,
  quote,
  unionDefinition
} from './types.ts'

type KotlinOptions = {
  ids?: readonly string[]
  internal?: readonly string[]
  wireTypes?: readonly string[]
  spans?: readonly string[]
  companions?: Record<string, string>
}

export function kotlinContracts(
  pkg: string,
  module: ContractModule,
  options: KotlinOptions = {}
) {
  return emitKotlin(pkg, module, options)
}

export function kotlinNodes(pkg: string, module: NodeModule) {
  return emitKotlin(pkg, module, {})
}

function emitKotlin(
  pkg: string,
  module: ContractModule | NodeModule,
  options: KotlinOptions
) {
  const { internal = [], wireTypes = [], spans = [] } = options
  const nodes = 'nodes' in module ? module.nodes : undefined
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

  const declarations = [...module.definitions.values()].filter(
    ({ name }) => !spans.includes(name) || wireTypes.includes(name)
  )
  checkKotlinNames(
    declarations.map(({ name }) => wireName(name)),
    'type names in ' + pkg
  )

  let needsScalarCount = false

  const initializer = kotlinInitializers(module, wireName, ids)

  function mappedField(field: ContractField): KotlinField {
    return {
      name: kotlinIdentifier(field.name),
      required: field.required,
      shape: mapped(field.shape),
      initializer: initializer(field)
    }
  }

  function mapped(shape: ContractShape): KotlinShape {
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
        return { ...shape, fields: shape.fields.map(mappedField) }
      case 'union':
        throw new Error('Unsupported inline Kotlin shape: union')
      default:
        return shape
    }
  }

  const definitions = declarations.map(def => {
    const { name } = def

    if (ids.has(name)) {
      return lines(
        '@Serializable',
        '@JvmInline',
        `value class ${wireName(name)}(val value: Long) {`,
        '    init {',
        '        require(value in 0..0xffffffffL)',
        '    }',
        '}'
      )
    }

    const hidden = internal.includes(name) || wireTypes.includes(name)

    if (def.shape.kind === 'union') {
      const variants = module
        .variants(def.shape)
        .map(({ tag, fields }) => ({ tag, fields: fields.map(mappedField) }))

      return unionDefinition(
        wireName(name),
        def.shape.discriminator,
        variants,
        hidden,
        !nodes
      )
    }

    return definition(
      wireName(name),
      mapped(def.shape),
      !!nodes && module.roots.some(root => root.name === name),
      hidden,
      !nodes,
      options.companions?.[name]
    )
  })

  return sourceFile(
    lines(
      '// Generated from Rust contracts. Do not edit.',
      spans.length > 0 &&
        '@file:kotlinx.serialization.UseSerializers(SpanSerializer::class)',
      'package ' + packageName(pkg)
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
      nodes.map(({ kind, schema, structure }) => {
        const leaf = structure.children.kind === 'leaf'
        const children = leaf
          ? ''
          : ', children: (DocumentBuilder.() -> Unit)? = null'

        return lines(
          `fun DocumentBuilder.node(span: Span, payload: ${typeName(schema.name)}${children}) =`,
          `    node(${quote(kind)}, span, payload${leaf ? '' : ', children'})`
        )
      }),
    nodes &&
      lines(
        'val schema = DocumentSchema(mapOf(',
        nodes.map(({ kind, schema, structure }) => {
          const arity =
            structure.children.kind === 'sequence'
              ? structure.children.arityField
              : undefined

          const shape = module.expanded(schema.name)

          const name = typeName(schema.name)
          const fields = payloadFields(shape, name)

          return lines(
            `    ${quote(kind)} to nodeDefinition<${name}>(${quote(structure.role)}, ${children(structure.children)},`,
            indent(indent(`payload = ${fields},`)),
            structure.parents &&
              `        parents = listOf(${structure.parents.map(quote).join(', ')}),`,
            arity && `        arity = { it.${kotlinIdentifier(arity)}.size },`,
            '    ),'
          )
        }),
        '))'
      )
  )
}
