import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../../infrastructure/json.ts'

export type CargoMetadata = {
  workspace_members: string[]
  packages: {
    id: string
    name: string
    features: Record<string, string[]>
    targets: { kind: string[] }[]
  }[]
}

const strings = (value: unknown, location: string) =>
  jsonArray(value, location).map(item => jsonString(item, location))

function parseCargoMetadata(output: string): CargoMetadata {
  const metadata = jsonObject(
    parseJson(output, 'cargo metadata'),
    'cargo metadata'
  )
  return {
    workspace_members: strings(
      metadata.workspace_members,
      'cargo workspace_members'
    ),
    packages: jsonArray(metadata.packages, 'cargo packages').map(item => {
      const crate = jsonObject(item, 'cargo package')
      const name = jsonString(crate.name, 'cargo package name')
      const features = jsonObject(crate.features, name + '.features')
      return {
        name,
        id: jsonString(crate.id, name + '.id'),
        features: Object.fromEntries(
          Object.entries(features).map(([key, value]) => [
            key,
            strings(value, name + ' feature ' + key)
          ])
        ),
        targets: jsonArray(crate.targets, name + '.targets').map(item => ({
          kind: strings(
            jsonObject(item, name + ' target').kind,
            name + ' target kind'
          )
        }))
      }
    })
  }
}

export function rustFeatureChecks(metadata: CargoMetadata): string[][] {
  const members = new Set(metadata.workspace_members)

  const libraryKinds = new Set([
    'lib',
    'rlib',
    'dylib',
    'cdylib',
    'staticlib',
    'proc-macro'
  ])

  const checks: string[][] = []

  for (const crate of metadata.packages) {
    if (
      !members.has(crate.id) ||
      !crate.targets.some(target =>
        target.kind.some(kind => libraryKinds.has(kind))
      )
    ) {
      continue
    }

    const base = ['check', '--locked', '--package', crate.name, '--lib']

    // Resolve each crate alone: workspace tests can supply features through
    // unrelated consumers and hide missing dependency-feature propagation.
    const combinations = Object.keys(crate.features)
      .filter(feature => feature !== 'default')
      .sort()
      .reduce<string[][]>(
        (sets, feature) => [...sets, ...sets.map(set => [...set, feature])],
        [[]]
      )

    for (const features of combinations) {
      checks.push([
        ...base,
        '--no-default-features',
        ...(features.length ? ['--features', features.join(',')] : [])
      ])
    }

    if (crate.features.default?.length) checks.push(base)
  }

  return checks
}

if (import.meta.main) {
  const cwd = fileURLToPath(new URL('../../../', import.meta.url))

  const metadata = spawnSync(
    'cargo',
    ['metadata', '--locked', '--no-deps', '--format-version', '1'],
    { cwd, encoding: 'utf8' }
  )
  if (metadata.error) throw metadata.error

  if (metadata.status !== 0) {
    throw new Error(metadata.stderr || 'cargo metadata failed')
  }

  const checks = rustFeatureChecks(parseCargoMetadata(metadata.stdout))

  for (const args of checks) {
    console.log('cargo ' + args.join(' '))
    const result = spawnSync('cargo', args, { cwd, stdio: 'inherit' })
    if (result.error) throw result.error

    if (result.status !== 0) process.exit(result.status ?? 1)
  }

  console.log(`${checks.length} independent Rust feature checks passed`)
}
