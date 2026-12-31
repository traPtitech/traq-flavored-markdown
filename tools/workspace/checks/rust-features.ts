import { spawnSync } from 'node:child_process'

import {
  type WorkspaceCrate,
  readCargoWorkspace
} from '../infrastructure/cargo-metadata.ts'
import { repositoryRoot } from '../paths.ts'

export function rustFeatureChecks(
  crates: readonly WorkspaceCrate[]
): string[][] {
  const libraryKinds = new Set([
    'lib',
    'rlib',
    'dylib',
    'cdylib',
    'staticlib',
    'proc-macro'
  ])

  const checks: string[][] = []

  for (const crate of crates) {
    if (!crate.targetKinds.some(kind => libraryKinds.has(kind))) continue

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
  const checks = rustFeatureChecks(readCargoWorkspace())

  for (const args of checks) {
    console.log('cargo ' + args.join(' '))
    const result = spawnSync('cargo', args, {
      cwd: repositoryRoot,
      stdio: 'inherit'
    })

    if (result.error) throw result.error

    if (result.status !== 0) process.exit(result.status ?? 1)
  }

  console.log(`${checks.length} independent Rust feature checks passed`)
}
