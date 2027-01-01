import path from 'node:path'

import type { NpmOwner } from '../descriptor.ts'
import { outputIndex } from '../generation/output-manifest.ts'
import { goModules } from '../go-workspace.ts'
import type { Version } from './version.ts'

export type ReleasePlan = {
  sourceRevision: string
  version: Version
  packages: { owner: NpmOwner; name: string; directory: string }[]
  changedFiles: string[]
  artifacts: string[]
}

export function releasePlan(
  version: Version,
  packages: ReleasePlan['packages'],
  generated: string[],
  sourceRevision: string
): ReleasePlan {
  return {
    sourceRevision,
    version,
    packages,
    changedFiles: [
      ...new Set([
        'package.json',
        'bun.lock',
        'go.work',
        outputIndex,
        ...packages.map(item => `${item.directory}/package.json`),
        ...goModules.flatMap(module => [
          path.posix.join(module.directory, 'go.mod'),
          path.posix.join(module.directory, 'go.sum')
        ]),
        ...generated,
        'packages/runtimes/traq/go/parser.wasm'
      ])
    ].sort(),
    artifacts: packages.map(item => `${item.directory}/dist`)
  }
}
