import { boolean, entries, invalid, record, string, strings } from './input.ts'
import type { ResolvedSchema } from './ir.ts'
import { parseSchema } from './read-schema.ts'
import type { NodeRole, NodeStructure } from './structure.ts'
import { parseSyntax } from './syntax.ts'

type NodeContract = {
  group: string
  schema: ResolvedSchema
  structure: NodeStructure
}

export type NodeManifest = { nodes: Record<string, NodeContract> }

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

export function parsePluginManifest(value: unknown, group: string) {
  const input = record(value, '$')

  return {
    ...parseNodeManifest(input),
    syntax: parseSyntax(input.syntax, group)
  }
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
