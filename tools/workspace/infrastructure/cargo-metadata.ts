import { execFileSync } from 'node:child_process'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../../infrastructure/json.ts'
import { repositoryRoot } from '../paths.ts'

export type CargoDependency = {
  name: string
  kind: string | null
  optional: boolean
}

const strings = (value: unknown, location: string) =>
  jsonArray(value, location).map(item => jsonString(item, location))

function parseDependency(value: unknown, crate: string): CargoDependency {
  const dependency = jsonObject(value, crate + ' dependency')
  const name = jsonString(dependency.name, crate + ' dependency name')
  const kind =
    dependency.kind === null
      ? null
      : jsonString(dependency.kind, crate + ' dependency kind')

  if (typeof dependency.optional !== 'boolean') {
    throw new Error(crate + ': expected optional flag for ' + name)
  }

  return { name, kind, optional: dependency.optional }
}

export function parseCargoWorkspace(value: unknown) {
  const metadata = jsonObject(value, 'cargo metadata')
  const members = new Set(
    strings(metadata.workspace_members, 'cargo workspace_members')
  )
  const crates = []

  for (const item of jsonArray(metadata.packages, 'cargo packages')) {
    const crate = jsonObject(item, 'cargo package')
    const id = jsonString(crate.id, 'cargo package id')
    if (!members.delete(id)) continue

    const name = jsonString(crate.name, 'cargo package name')
    const features = jsonObject(crate.features, name + '.features')

    crates.push({
      name,
      manifestPath: jsonString(crate.manifest_path, name + '.manifest_path'),
      dependencies: jsonArray(crate.dependencies, name + '.dependencies').map(
        item => parseDependency(item, name)
      ),
      features: Object.fromEntries(
        Object.entries(features).map(([key, value]) => [
          key,
          strings(value, name + ' feature ' + key)
        ])
      ),
      targetKinds: jsonArray(crate.targets, name + '.targets').flatMap(item =>
        strings(jsonObject(item, name + ' target').kind, name + ' target kind')
      )
    })
  }

  if (members.size) {
    throw new Error(
      'Missing Cargo workspace members: ' + [...members].join(', ')
    )
  }

  return crates
}

export type WorkspaceCrate = ReturnType<typeof parseCargoWorkspace>[number]

export function readCargoWorkspace() {
  const output = execFileSync(
    'cargo',
    ['metadata', '--locked', '--no-deps', '--format-version', '1'],
    {
      cwd: repositoryRoot,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024
    }
  )

  return parseCargoWorkspace(parseJson(output, 'cargo metadata'))
}
