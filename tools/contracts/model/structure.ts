import {
  boolean,
  checkKeys,
  invalid,
  nonemptyString,
  record,
  strings
} from './input.ts'

const nodeRoles = ['block', 'inline', 'structural', 'opaque'] as const
export type NodeRole = (typeof nodeRoles)[number]

export type NodeStructure = {
  role: NodeRole
  parents?: string[]
  children:
    | { kind: 'leaf' | 'any' }
    | { kind: 'roles'; roles: NodeRole[]; nonempty: boolean }
    | { kind: 'types'; types: string[]; nonempty: boolean }
    | { kind: 'sequence'; prefix: string[]; rest: string; arityField?: string }
}

function role(value: unknown, path: string): NodeRole {
  return nodeRoles.find(role => role === value) ?? invalid(path)
}

function names(value: unknown, path: string, nonempty = false) {
  const list = strings(value, path)
  if (nonempty && !list.length) invalid(path)

  for (const [index, name] of list.entries()) {
    if (!name) invalid(path + '[' + index + ']')
  }

  return list
}

function parseChildren(
  value: unknown,
  path: string
): NodeStructure['children'] {
  const input = record(value, path)
  const { kind } = input

  switch (kind) {
    case 'leaf':
    case 'any':
      checkKeys(input, path, ['kind'])
      return { kind }

    case 'roles': {
      checkKeys(input, path, ['kind', 'roles', 'nonempty'])
      const nonempty = boolean(input.nonempty, path + '.nonempty')
      const roles = names(input.roles, path + '.roles', nonempty).map(
        (name, index) => role(name, path + '.roles[' + index + ']')
      )

      return { kind, roles, nonempty }
    }

    case 'types': {
      checkKeys(input, path, ['kind', 'types', 'nonempty'])
      const nonempty = boolean(input.nonempty, path + '.nonempty')
      const types = names(input.types, path + '.types', nonempty)

      return { kind, types, nonempty }
    }

    case 'sequence':
      checkKeys(input, path, ['kind', 'prefix', 'rest', 'arityField'])
      return {
        kind,
        prefix: names(input.prefix, path + '.prefix'),
        rest: nonemptyString(input.rest, path + '.rest'),
        ...(input.arityField === undefined
          ? {}
          : {
              arityField: nonemptyString(input.arityField, path + '.arityField')
            })
      }

    default:
      invalid(path + '.kind')
  }
}

export function parseStructure(value: unknown, path: string): NodeStructure {
  const input = record(value, path)
  checkKeys(input, path, ['role', 'children', 'parents'])

  const placement = {
    role: role(input.role, path + '.role'),
    children: parseChildren(input.children, path + '.children')
  }
  if (input.parents === undefined) return placement

  const parents = names(input.parents, path + '.parents', true)
  if (new Set(parents).size !== parents.length) invalid(path + '.parents')

  return { ...placement, parents: parents.sort() }
}
