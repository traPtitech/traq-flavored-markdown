import type { ContractDefinition, ContractField } from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import type { NodeModule } from '../../model/nodes.ts'
import { initializer } from './defaults.ts'
import {
  checkKotlinNames,
  enumName,
  kotlinIdentifier,
  packageName,
  typeName,
  variantClass
} from './names.ts'
import {
  type KotlinDeclaration,
  type KotlinField,
  type KotlinType,
  constraints,
  kotlinType
} from './types.ts'

export type KotlinOptions = {
  ids?: readonly string[]
  internal?: readonly string[]
  wireTypes?: readonly string[]
  spans?: readonly string[]
  companions?: Record<string, string>
}

function checkBindings(
  module: ContractModule,
  ids: ReadonlySet<string>,
  spans: readonly string[]
) {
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
}

function sharedFields(variants: { fields: KotlinField[] }[]) {
  return (variants[0]?.fields ?? []).filter(
    field =>
      field.initializer === undefined &&
      variants.every(variant =>
        variant.fields.some(
          other =>
            other.name === field.name &&
            other.initializer === undefined &&
            other.type.name === field.type.name
        )
      )
  )
}

export function planKotlin(
  pkg: string,
  module: ContractModule | NodeModule,
  options: KotlinOptions = {}
) {
  const { internal = [], wireTypes = [], spans = [] } = options
  const nodes = 'nodes' in module ? module.nodes : undefined
  const payloads = new Set(nodes?.map(node => node.payloadName))
  const roots = new Set(module.roots.map(root => root.name))
  const ids = new Set(options.ids)
  checkBindings(module, ids, spans)

  const wireName = (name: string) =>
    wireTypes.includes(name) ? 'Wire' + name : typeName(name)
  const declarations = new Map<string, KotlinDeclaration>()
  const imports = {
    lists: false,
    scalarCount: false,
    spans: spans.length > 0,
    valueClasses: ids.size > 0
  }

  function lookup(name: string): KotlinType {
    if (spans.includes(name)) return { kind: 'span', name: 'Span' }

    const declaration = declarations.get(name)
    if (!declaration) throw new Error('Unknown Kotlin type: ' + name)
    return declaration
  }

  function field(input: ContractField): KotlinField {
    const name = kotlinIdentifier(input.name)
    const type = kotlinType(input.shape, lookup, imports)
    const resolved = module.field(input)

    return {
      key: input.name,
      name,
      type,
      initializer: initializer(resolved, type),
      checks: constraints(name, resolved.shape, imports, lookup)
    }
  }

  function planDeclaration({
    name: key,
    shape
  }: ContractDefinition): KotlinDeclaration {
    const name = wireName(key)
    const base = {
      name,
      internal: internal.includes(key) || wireTypes.includes(key)
    }

    if (ids.has(key)) {
      return {
        ...base,
        kind: 'value',
        inner: { kind: 'scalar', name: 'Long' },
        checks: ['require(value in 0..0xffffffffL)']
      }
    }

    switch (shape.kind) {
      case 'object':
        return {
          ...base,
          kind: 'record',
          fields: shape.fields.map(field),
          payload: payloads.has(key),
          companion: options.companions?.[key]
        }

      case 'literal':
      case 'enum': {
        const values = shape.kind === 'literal' ? [shape.value] : shape.values
        const entries = values.map(key => ({ key, name: enumName(key) }))
        checkKotlinNames(
          entries.map(entry => entry.name),
          'enum names in ' + name
        )

        return {
          ...base,
          kind: 'enum',
          entries,
          literal: shape.kind === 'literal'
        }
      }

      case 'union': {
        const variants = module.variants(shape).map(({ tag, fields }) => {
          if (!/^[a-z][a-zA-Z0-9_]*$/.test(tag)) {
            throw new Error('Invalid Kotlin union tag: ' + tag)
          }

          return { tag, name: variantClass(tag), fields: fields.map(field) }
        })

        checkKotlinNames(
          variants.map(variant => variant.name),
          'variant names in ' + name
        )

        return {
          ...base,
          kind: 'union',
          discriminator: shape.discriminator,
          variants,
          shared: sharedFields(variants)
        }
      }

      default: {
        const target = kotlinType(shape, lookup, imports)

        // A root can be decoded without an enclosing record to enforce its bounds.
        if (roots.has(key)) {
          const checks = constraints(
            'value',
            module.expanded(key),
            imports,
            lookup
          )

          if (checks.length) {
            imports.valueClasses = true
            return { ...base, kind: 'value', inner: target, checks }
          }
        }

        return { ...base, kind: 'alias', target }
      }
    }
  }

  // References reuse the exact declaration that will be emitted for their target.
  for (const definition of module.dependencyOrder) {
    if (
      spans.includes(definition.name) &&
      !wireTypes.includes(definition.name)
    ) {
      continue
    }

    declarations.set(definition.name, planDeclaration(definition))
  }

  const ordered = [...module.definitions.keys()].flatMap(
    key => declarations.get(key) ?? []
  )
  checkKotlinNames(
    ordered.map(declaration => declaration.name),
    'type names in ' + pkg
  )

  const bindings = nodes?.map(
    ({ kind, name: key, payloadName, structure, arityField }) => {
      const { name } = lookup(key)
      const record = lookup(payloadName)
      if (record.kind !== 'record') {
        throw new Error('Expected Kotlin payload record: ' + name)
      }

      const arity =
        arityField === undefined ? undefined : kotlinIdentifier(arityField)

      return { kind, name, record, structure, arity }
    }
  )

  return {
    pkg: packageName(pkg),
    imports,
    declarations: ordered,
    nodes: bindings
  }
}

export type KotlinPlan = ReturnType<typeof planKotlin>
