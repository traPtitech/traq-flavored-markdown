import type { DeepReadonly, Node, NodeVariant } from './tree.js'
import { type Check, type Shape, fields, object } from './validation.js'

export type NodeRole = 'block' | 'inline' | 'structural' | 'opaque'

export interface NodeStructure {
  readonly role: NodeRole

  /** When present, require a direct parent declared by the active schema. */
  readonly parents?: readonly string[] | undefined

  readonly children:
    | { readonly kind: 'leaf' | 'any' }
    | {
        readonly kind: 'roles'
        readonly roles: readonly NodeRole[]
        readonly nonempty: boolean
      }
    | {
        readonly kind: 'types'
        readonly types: readonly string[]
        readonly nonempty: boolean
      }
    | {
        readonly kind: 'sequence'
        readonly prefix: readonly string[]
        readonly rest: string
        readonly arityField?: string | undefined
      }
}

function sameNames(left: readonly string[], right: readonly string[]) {
  return (
    left.length === right.length &&
    left.every((name, index) => name === right[index])
  )
}

// Definitions normalize unordered constraints while preserving sequence order.
export function sameNodeStructure(
  left: NodeStructure,
  right: NodeStructure
): boolean {
  if (left === right) return true
  if (
    left.role !== right.role ||
    !sameNames(left.parents ?? [], right.parents ?? [])
  ) {
    return false
  }

  const a = left.children
  const b = right.children

  switch (a.kind) {
    case 'any':
    case 'leaf':
      return a.kind === b.kind
    case 'roles':
      return (
        b.kind === 'roles' &&
        a.nonempty === b.nonempty &&
        sameNames(a.roles, b.roles)
      )
    case 'types':
      return (
        b.kind === 'types' &&
        a.nonempty === b.nonempty &&
        sameNames(a.types, b.types)
      )
    case 'sequence':
      return (
        b.kind === 'sequence' &&
        a.rest === b.rest &&
        a.arityField === b.arityField &&
        sameNames(a.prefix, b.prefix)
      )
  }
}

const roles = new Set<NodeRole>(['block', 'inline', 'structural', 'opaque'])
const ownedDefinitions = new WeakSet<NodeDefinition>()

/** Internal cache identity: only defineNode creates immutable declarations. */
export function isOwnedDefinition(value: NodeDefinition): boolean {
  return ownedDefinitions.has(value)
}

function snapshotParents(input: readonly string[]): readonly string[] {
  const kinds = Array.isArray(input) ? [...input] : undefined

  if (
    !kinds?.length ||
    kinds.some(kind => typeof kind !== 'string' || !kind) ||
    new Set(kinds).size !== kinds.length
  ) {
    throw new TypeError('Invalid node parent constraint')
  }

  return Object.freeze(kinds.sort())
}

/** Copy declaration metadata so later mutations cannot change a validation contract. */
function snapshotStructure(value: StructureInput): NodeStructure {
  if (!value) throw new TypeError('Invalid node structure')

  const { role, children: inputChildren, parents } = value
  const children =
    typeof inputChildren === 'string' ? { kind: inputChildren } : inputChildren

  if (!roles.has(role) || !children) {
    throw new TypeError('Invalid node structure')
  }

  const kind = children.kind
  let copy: NodeStructure['children']

  switch (kind) {
    case 'leaf':
    case 'any':
      copy = { kind }
      break
    case 'roles': {
      const { roles: input, nonempty } = children
      const values = Array.isArray(input) ? [...input] : undefined
      if (
        !values ||
        values.some(role => !roles.has(role)) ||
        typeof nonempty !== 'boolean'
      ) {
        throw new TypeError('Invalid node role constraint')
      }

      copy = {
        kind: 'roles',
        roles: Object.freeze([...new Set(values)].sort()),
        nonempty
      }

      break
    }
    case 'types': {
      const { types: input, nonempty } = children
      const values = Array.isArray(input) ? [...input] : undefined
      if (
        !values ||
        values.some(type => typeof type !== 'string') ||
        typeof nonempty !== 'boolean'
      ) {
        throw new TypeError('Invalid node type constraint')
      }

      copy = {
        kind: 'types',
        types: Object.freeze([...new Set(values)].sort()),
        nonempty
      }

      break
    }
    case 'sequence': {
      const { prefix, rest, arityField } = children
      const values = Array.isArray(prefix) ? [...prefix] : undefined
      if (
        !values ||
        values.some(type => typeof type !== 'string') ||
        typeof rest !== 'string' ||
        (arityField !== undefined && typeof arityField !== 'string')
      ) {
        throw new TypeError('Invalid child sequence constraint')
      }

      copy = {
        kind: 'sequence',
        prefix: Object.freeze(values),
        rest,
        ...(arityField === undefined ? {} : { arityField })
      }

      break
    }
    default:
      throw new TypeError('Invalid node child constraint')
  }

  return Object.freeze({
    role,
    ...(parents === undefined ? {} : { parents: snapshotParents(parents) }),
    children: Object.freeze(copy)
  })
}

/** The shared identity and payload validator for a node kind. */
export interface NodeDefinition<K extends NodeVariant = NodeVariant> {
  readonly kind: K['kind']
  readonly validateData: (data: unknown) => boolean
  readonly structure: NodeStructure
  is<T extends NodeVariant>(node: T): node is T & DeepReadonly<K>
}

type StructureInput = Omit<NodeStructure, 'children'> & {
  readonly children: NodeStructure['children'] | 'leaf' | 'any'
}

interface NodeOptions<Kind extends string, Data> {
  readonly kind: Kind
  readonly data: Data
  readonly structure?: StructureInput
}

function payloadValidator(data: Check | Record<string, Check>): Check {
  if (typeof data === 'function') return data
  if (!object(data)) throw new TypeError('Expected a node data validator')

  const prototype = Object.getPrototypeOf(data)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Expected a plain record of node data validators')
  }

  const required: Record<string, Check> = Object.create(null)

  for (const key of Reflect.ownKeys(data)) {
    const field = Object.getOwnPropertyDescriptor(data, key)
    if (
      typeof key !== 'string' ||
      !field?.enumerable ||
      !('value' in field) ||
      typeof field.value !== 'function'
    ) {
      throw new TypeError('Expected a validator for each node data field')
    }

    required[key] = field.value
  }

  return value => fields(value, required)
}

export function defineNode<Kind extends string, Data>(
  options: NodeOptions<Kind, (data: unknown) => data is Data>
): NodeDefinition<{ kind: Kind; data: Data }>
export function defineNode<
  Kind extends string,
  Fields extends Record<string, Check>
>(
  options: NodeOptions<Kind, Fields>
): NodeDefinition<{ kind: Kind; data: Shape<Fields> }>
export function defineNode<Kind extends string>(
  options: NodeOptions<Kind, Check>
): NodeDefinition<{ kind: Kind; data: unknown }>
export function defineNode({
  kind,
  data,
  structure = { role: 'opaque', children: 'any' }
}: NodeOptions<string, Check | Record<string, Check>>): NodeDefinition {
  if (typeof kind !== 'string' || !kind) {
    throw new TypeError('Expected node kind and payload validator')
  }

  const validateData = payloadValidator(data)
  const definition = Object.freeze({
    kind,
    validateData,
    structure: snapshotStructure(structure),

    is<T extends NodeVariant>(node: T): node is T & DeepReadonly<NodeVariant> {
      return node.kind === kind && validateData(node.data)
    }
  })

  ownedDefinitions.add(definition)
  return definition
}

export type DefinedNode<D extends NodeDefinition> =
  D extends NodeDefinition<infer K> ? Node & DeepReadonly<K> : never

/** Evaluate the same placement constraints used by native and generated consumers. */
export function validateStructure(
  node: Node,
  parentKind: string | undefined,
  { parents, children: rule }: NodeStructure,
  definitions: ReadonlyMap<string, NodeDefinition>
): void {
  if (
    parents &&
    (parentKind === undefined ||
      !definitions.has(parentKind) ||
      !parents.includes(parentKind))
  ) {
    throw new TypeError('Invalid node parent: ' + node.kind)
  }

  if (rule.kind === 'any') return

  const children = node.children ?? []
  let valid: boolean

  switch (rule.kind) {
    case 'leaf':
      valid = children.length === 0
      break
    case 'roles':
      valid =
        (!rule.nonempty || children.length > 0) &&
        children.every(child =>
          rule.roles.includes(
            definitions.get(child.kind)?.structure.role ?? 'opaque'
          )
        )

      break
    case 'types':
      valid =
        (!rule.nonempty || children.length > 0) &&
        children.every(child => rule.types.includes(child.kind))

      break
    case 'sequence': {
      const data = node.data

      const arity =
        rule.arityField !== undefined && object(data)
          ? data[rule.arityField]
          : undefined

      const width = Array.isArray(arity) ? arity.length : 0

      valid =
        (rule.arityField === undefined || width > 0) &&
        children.length >= rule.prefix.length &&
        children.every(
          (child, index) =>
            child.kind === (rule.prefix[index] ?? rule.rest) &&
            (rule.arityField === undefined ||
              (child.children?.length ?? 0) === width)
        )

      break
    }
  }

  if (!valid) throw new TypeError('Invalid node children: ' + node.kind)
}
