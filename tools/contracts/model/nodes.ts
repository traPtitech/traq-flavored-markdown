import { layout } from './binary.ts'
import { boolean, entries, invalid, record, string, strings } from './input.ts'
import type { ResolvedSchema } from './ir.ts'
import { contractModule } from './module.ts'
import { parseSchema } from './read-schema.ts'
import type { NodeRole, NodeStructure } from './structure.ts'
import { parseSyntax } from './syntax.ts'

type NodeContract = {
  group: string
  schema: ResolvedSchema
  structure: NodeStructure
}

export type NodeManifest = { nodes: Record<string, NodeContract> }

export type NodeModule = ReturnType<typeof nodeModule>

/** A plugin group has one payload namespace shared by all host languages. */
export function nodeModule(
  entries: Readonly<Record<string, Pick<NodeContract, 'schema' | 'structure'>>>
) {
  const nodes = Object.entries(entries).map(
    ([kind, { schema, structure }]) => ({ kind, schema, structure })
  )
  const names = new Set<string>()

  for (const { schema } of nodes) {
    const name = schema.name.toLowerCase()
    if (names.has(name)) {
      throw new Error('Duplicate generated payload type: ' + name)
    }
    names.add(name)
  }

  const module = contractModule(nodes.map(({ schema }) => schema))

  // All hosts must be able to represent every payload in TFMB.
  for (const { schema, structure } of nodes) {
    const payload = module.expanded(schema.name)
    layout(payload)

    const { children } = structure
    if (children.kind !== 'sequence' || children.arityField === undefined) {
      continue
    }

    const key = children.arityField
    const field =
      payload.kind === 'object'
        ? payload.fields.find(field => field.name === key)
        : undefined
    if (field?.shape.kind !== 'array') {
      throw new Error(`Expected array for child arity: ${schema.name}.${key}`)
    }
  }

  return { ...module, nodes }
}

const nodeRoles = ['block', 'inline', 'structural', 'opaque'] as const

function role(value: unknown, path: string): NodeRole {
  return nodeRoles.find(role => role === value) ?? invalid(path)
}

function structure(value: unknown, path: string): NodeStructure {
  const input = record(value, path),
    children = record(input.children, path + '.children')

  const kind = children.kind
  let result: NodeStructure['children']

  switch (kind) {
    case 'leaf':
    case 'any':
      result = { kind }
      break

    case 'roles':
      result = {
        kind,
        roles: strings(children.roles, path).map(value => role(value, path)),
        nonempty: boolean(children.nonempty, path)
      }

      break

    case 'types':
      result = {
        kind,
        types: strings(children.types, path),
        nonempty: boolean(children.nonempty, path)
      }

      break

    case 'sequence':
      result = {
        kind,
        prefix: strings(children.prefix, path + '.prefix'),
        rest: string(children.rest, path + '.rest'),
        ...(children.arityField === undefined
          ? {}
          : { arityField: string(children.arityField, path + '.arityField') })
      }

      break

    default:
      invalid(path + '.children.kind')
  }

  const placement = { role: role(input.role, path + '.role'), children: result }
  if (input.parents === undefined) return placement

  const parents = strings(input.parents, path + '.parents')

  if (
    !parents.length ||
    parents.some(parent => !parent) ||
    new Set(parents).size !== parents.length
  ) {
    invalid(path + '.parents')
  }

  return { ...placement, parents: parents.sort() }
}

export function assertNodeGroup(
  group: string,
  nodes: Readonly<Record<string, { group: string }>>
) {
  for (const [kind, node] of Object.entries(nodes)) {
    if (node.group !== group) {
      throw new Error(
        `${kind}: expected ${group} contract group, got ${node.group}`
      )
    }

    if (!kind.startsWith(group + '.')) {
      throw new Error(`${kind}: expected ${group} wire namespace`)
    }
  }
}

export function parsePluginManifest(value: unknown, group: string) {
  const input = record(value, '$')

  const { nodes } = parseNodeManifest(input)
  assertNodeGroup(group, nodes)

  return { nodes, syntax: parseSyntax(input.syntax, group) }
}

export function parseNodeManifest(value: unknown): NodeManifest {
  const input = record(value, '$')

  return {
    nodes: entries(input.nodes, '$.nodes', (value, path) => {
      const node = record(value, path)

      return {
        group: string(node.group, path + '.group'),
        schema: parseSchema(node.schema, path + '.schema'),
        structure: structure(node.structure, path + '.structure')
      }
    })
  }
}
