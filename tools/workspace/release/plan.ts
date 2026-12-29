import path from 'node:path'

import {
  outputIndex,
  readOutputIndex
} from '../../contracts/io/output-manifest.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { goModules } from '../go-workspace.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { type PackageName, packageRoot, repositoryRoot } from '../paths.ts'
import { type Version, goVersion } from './version.ts'

type ReleasePlan = {
  sourceRevision: string
  version: Version
  packages: { owner: PackageName; name: string; directory: string }[]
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

export async function loadReleasePlan(
  label: string,
  root = repositoryRoot,
  sourceRevision?: string
) {
  const version = goVersion(label)

  const [{ manifests, graph }, generated] = await Promise.all([
    readNpmPackageGraph(root),
    readOutputIndex(root)
  ])

  return releasePlan(
    version,
    graph.order.map(owner => ({
      owner,
      name: manifests[owner].name,
      directory: path
        .relative(repositoryRoot, packageRoot(owner))
        .replaceAll('\\', '/')
    })),
    generated.outputs.map(output => output.path),
    sourceRevision ??
      (await captureProcess('git', ['rev-parse', 'HEAD'], root)).trim()
  )
}

type ReleaseAction =
  { kind: 'npm'; name: string } | { kind: 'tag'; name: string }

type ReleaseState = {
  revision: string
  completed: ReleaseAction[]
  pending: ReleaseAction[]
}

export type ReleasePorts = {
  publishedIntegrity(name: string, version: string): Promise<string | undefined>
  archiveIntegrity(name: string): Promise<string>
  tagRevision(tag: string): Promise<string | undefined>
  publishPackage(name: string, version: Version): Promise<void>
  publishTag(tag: string, revision: string): Promise<void>
}

export async function inspectRelease(
  plan: ReleasePlan,
  revision: string,
  ports: Pick<
    ReleasePorts,
    'publishedIntegrity' | 'archiveIntegrity' | 'tagRevision'
  >
): Promise<ReleaseState> {
  const state: ReleaseState = { revision, completed: [], pending: [] }

  for (const item of plan.packages) {
    const action: ReleaseAction = { kind: 'npm', name: item.name }
    const published = await ports.publishedIntegrity(
      item.name,
      plan.version.npm
    )
    if (published === undefined) {
      state.pending.push(action)
      continue
    }

    const local = await ports.archiveIntegrity(item.name)
    if (local !== published) {
      throw new Error(
        'Published archive differs from the prepared package: ' + item.name
      )
    }

    state.completed.push(action)
  }

  const tag = plan.version.tag
  const current = await ports.tagRevision(tag)
  if (current !== undefined && current !== revision) {
    throw new Error(
      `Published tag ${tag} points to ${current}, expected ${revision}`
    )
  }

  ;(current ? state.completed : state.pending).push({
    kind: 'tag',
    name: tag
  })

  return state
}

/** Re-inspect services on every run; only missing actions are executed. */
export async function resumeRelease(
  plan: ReleasePlan,
  revision: string,
  ports: ReleasePorts,
  npmOnly = false
) {
  const state = await inspectRelease(plan, revision, ports)

  for (const action of state.pending) {
    if (action.kind === 'npm') {
      await ports.publishPackage(action.name, plan.version)
    } else if (!npmOnly) await ports.publishTag(action.name, revision)
  }

  return state
}
