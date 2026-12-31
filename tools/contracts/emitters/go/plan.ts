import type { ContractDefinition } from '../../model/ir.ts'
import type { ContractModule } from '../../model/module.ts'
import type { NodeModule } from '../../model/nodes.ts'
import { GoNames, enumName, fieldName } from './names.ts'
import { type GoField, goTypes } from './types.ts'

export type GoOptions = {
  reservedNames?: readonly string[]
  wireTypes?: readonly string[]
  privateTypes?: boolean
  publicEnumConstants?: readonly string[]
  externalTypes?: readonly string[]
  collapseNullable?: boolean
}

const decoderMethods = ['UnmarshalJSON', 'DecodeContract']

function members(scope: string, methods: readonly string[]) {
  const names = new GoNames(scope)
  for (const method of methods) names.add(method)
  return names
}

export function planGo(
  module: ContractModule,
  {
    reservedNames = [],
    wireTypes = [],
    privateTypes = false,
    publicEnumConstants = [],
    externalTypes = [],
    collapseNullable = false
  }: GoOptions = {}
) {
  const names = new GoNames('declarations')
  const declarations = new Map<string, string>()
  const enumConstants = new Map<string, string>()

  for (const name of reservedNames) names.add(name)

  for (const name of module.definitions.keys()) {
    const exported = fieldName(name)
    let local = exported

    if (wireTypes.includes(name)) {
      local = 'wire' + exported
    } else if (privateTypes) {
      local = exported.charAt(0).toLowerCase() + exported.slice(1)
    }

    declarations.set(name, names.add(local))
  }

  // A private decoder can supply constants for a public type owned by the host.
  for (const name of publicEnumConstants) {
    if (
      module.definitions.get(name)?.shape.kind !== 'enum' ||
      externalTypes.includes(name)
    ) {
      throw new Error('Expected a local Go enum: ' + name)
    }

    const local = declarations.get(name)!
    const exported = fieldName(name)
    if (local !== exported) enumConstants.set(local, names.add(exported))
  }

  function lookup(key: string) {
    const name = declarations.get(key)
    if (!name) throw new Error('Unknown Go declaration: ' + key)
    return name
  }

  const types = goTypes(module, lookup, collapseNullable)

  function representation(name: string, { shape }: ContractDefinition) {
    switch (shape.kind) {
      case 'reference':
        return { kind: 'alias', target: lookup(shape.name) } as const

      case 'enum': {
        const constantType = enumConstants.get(name) ?? name
        const entries = shape.values.map(key => ({
          key,
          name: names.add(constantType + enumName(key))
        }))

        return { kind: 'enum', constantType, entries } as const
      }

      case 'object': {
        const fields = types.fields(shape.fields, members(name, decoderMethods))
        return { kind: 'object', fields } as const
      }

      case 'union': {
        const discriminator = shape.discriminator
        const tagField = fieldName(discriminator)
        const variantsScope = members(name, [...decoderMethods, 'MarshalJSON'])
        const variants = module.variants(shape).map(({ tag, fields }) => {
          const member = variantsScope.add(enumName(tag))
          const variant = names.add(name + member)
          if (variant === tagField) {
            throw new Error('Conflicting Go discriminator: ' + tagField)
          }

          return {
            tag,
            member,
            name: variant,
            fields: types.fields(fields, new GoNames(variant))
          }
        })

        return { kind: 'union', discriminator, tagField, variants } as const
      }

      case 'nullable':
        return {
          kind: 'pointerAlias',
          inner: types.value(shape.inner)
        } as const

      default:
        return { kind: 'defined', value: types.value(shape) } as const
    }
  }

  // A root decoder needs a defined receiver type. A Go pointer cannot supply one.
  for (const root of module.roots) {
    if (
      !externalTypes.includes(root.name) &&
      module.resolveType(root.shape).shape.kind === 'nullable'
    ) {
      throw new Error('Unsupported nullable Go root: ' + root.name)
    }
  }

  const definitions = [...module.definitions.values()]
    .filter(definition => !externalTypes.includes(definition.name))
    .map(definition => {
      const name = lookup(definition.name)
      const description =
        definition.description?.trim().replace(/\s+/g, ' ') ??
        'represents the ' + definition.name + ' contract.'
      return { name, description, ...representation(name, definition) }
    })

  function checkImports(imports: ReadonlySet<string>) {
    for (const name of imports) names.check(name)
  }

  return { definitions, lookup, checkImports }
}

export type GoPlan = ReturnType<typeof planGo>
export type GoDeclaration = GoPlan['definitions'][number]

// Only these two shapes are completely validated by the binary reader.
function scalarField(fields: GoField[]) {
  if (!fields.length) return { kind: 'empty' } as const
  const field = fields[0]
  if (
    fields.length === 1 &&
    field &&
    field.presence.kind === 'required' &&
    field.value.kind === 'string' &&
    field.value.minLength === undefined &&
    field.value.maxLength === undefined
  ) {
    return { kind: 'string', field } as const
  }

  return undefined
}

export function planGoNodes(module: NodeModule) {
  const plan = planGo(module, {
    reservedNames: [
      'NewPayload',
      ...module.nodes.map(({ schema }) => fieldName(schema.name) + 'Name')
    ]
  })
  const definitions = new Map(plan.definitions.map(def => [def.name, def]))
  const receivers = new Set<string>()

  const nodes = module.nodes.map(({ kind, schema, structure }) => {
    const name = plan.lookup(schema.name)
    const target = module.resolveType({ kind: 'reference', name: schema.name })
    const receiver = plan.lookup(target.name ?? schema.name)
    if (receivers.has(receiver)) {
      throw new Error('Duplicate Go payload type: ' + receiver)
    }

    receivers.add(receiver)

    const definition = definitions.get(receiver)
    if (definition?.kind !== 'object' && definition?.kind !== 'union') {
      throw new Error('Expected Go payload record: ' + name)
    }

    const scalar =
      definition.kind === 'object' ? scalarField(definition.fields) : undefined
    const children = structure.children
    const arity =
      children.kind === 'sequence' && children.arityField !== undefined
        ? fieldName(children.arityField)
        : undefined
    const scope = members(receiver, [
      'NodePayload',
      'NodeKind',
      'NodeStructure'
    ])
    if (scalar !== undefined) scope.add('DecodeScalar')
    if (arity) scope.add('ChildArity')
    if (definition.kind === 'object') {
      for (const field of definition.fields) scope.add(field.name)
    } else {
      for (const variant of definition.variants) scope.add(variant.member)
    }

    return { kind, name, receiver, structure, scalar, arity }
  })

  return { plan, nodes }
}

export type GoNode = ReturnType<typeof planGoNodes>['nodes'][number]
