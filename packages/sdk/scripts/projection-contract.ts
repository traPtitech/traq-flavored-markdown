import path from 'node:path'

import {
  invalid,
  record,
  string
} from '../../../tools/contracts/model/input.ts'
import {
  type ArtifactManifest,
  type OperationRole,
  parseOperationRole
} from '../../../tools/contracts/model/manifest.ts'

// These are the lifecycle hooks implemented by both Wasm hosts.
const hooks = [
  'prepareParser',
  'parsePrepared',
  'dropParser',
  'configureProcessor',
  'process'
] as const

export function parseProjectionContract(value: unknown) {
  const contract = record(value, '$')
  const modes = record(contract.modes, '$.modes')
  const roles = record(contract.roles, '$.roles')
  const documentModes = {
    omit: string(modes.omit, '$.modes.omit'),
    plain: string(modes.plain, '$.modes.plain'),
    withSyntax: string(modes.withSyntax, '$.modes.withSyntax')
  }
  const names = Object.values(documentModes)

  if (
    names.includes('') ||
    new Set(names).size !== names.length ||
    Object.keys(modes).length !== names.length
  ) {
    invalid('$.modes')
  }

  if (Object.keys(roles).length !== hooks.length) invalid('$.roles')

  return {
    modes: documentModes,
    roles: Object.fromEntries(
      hooks.map(name => [
        name,
        parseOperationRole(roles[name], '$.roles.' + name)
      ])
    )
  }
}

export async function readProjectionContract(directory: string) {
  const file = Bun.file(path.join(directory, 'projection.json'))

  return parseProjectionContract(await file.json())
}

export function validateProjectionRoles(
  artifact: ArtifactManifest,
  roles: Record<string, OperationRole>
) {
  const declared = new Set(artifact.processingOperations)

  for (const [name, role] of Object.entries(roles)) {
    const operation = artifact.abi.operations[name]

    if (!declared.delete(name) || !operation) {
      throw new Error('Missing projection operation: ' + name)
    }

    if (
      operation.input !== role.input ||
      operation.result !== role.result ||
      !Bun.deepEquals(operation.params, role.params)
    ) {
      throw new Error('Incompatible projection operation: ' + name)
    }
  }

  if (declared.size) {
    throw new Error(
      'Unexpected projection operations: ' + [...declared].join(', ')
    )
  }
}
