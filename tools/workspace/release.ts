import path from 'node:path'

import { packWorkspace } from './checks/package-archives.ts'
import { readOutputIndex } from './generation/output-manifest.ts'
import { repositoryRoot } from './paths.ts'
import { checkGoRelease, planGoPreparation } from './release/go.ts'
import { releasePlan } from './release/plan.ts'
import { inspectRelease, resumeRelease } from './release/publication.ts'
import {
  currentRevision,
  dryRun,
  prepareNpm,
  releasePorts
} from './release/services.ts'
import { type Version, goVersion } from './release/version.ts'
import { readWorkspace, validateWorkspace } from './release/workspace.ts'

const modes = [
  'prepare',
  'check',
  'dry-run',
  'publish',
  'plan',
  'files',
  'inspect',
  'resume'
] as const

type Mode = (typeof modes)[number]

const usage = `usage: bun tools/workspace/release.ts v<version> [${modes.map(mode => '--' + mode).join('|')}]`

export const parseRelease = (
  args: string[]
): { mode: Mode; version: Version } => {
  const [label, ...options] = args
  if (!label || options.length > 1) throw new Error(usage)

  let version
  try {
    version = goVersion(label)
  } catch (cause) {
    throw new Error(usage, { cause })
  }

  const [option] = options
  const mode =
    option === undefined
      ? 'dry-run'
      : modes.find(mode => option === '--' + mode)
  if (!mode) throw new Error(usage)

  return { version, mode }
}

export async function runRelease(args: string[]) {
  const { version, mode } = parseRelease(args)
  const workspace = await readWorkspace()
  const target =
    mode === 'prepare' || mode === 'plan' || mode === 'files'
      ? undefined
      : version
  const validated = validateWorkspace(workspace, target)
  const { packages } = validated

  if (mode === 'plan' || mode === 'files') {
    const generated = await readOutputIndex(repositoryRoot)
    const plan = releasePlan(
      version,
      packages,
      generated.outputs.map(output => output.path),
      process.env.RELEASE_SOURCE_SHA ?? (await currentRevision())
    )

    if (mode === 'plan') {
      console.log(JSON.stringify(plan, null, 2))
      return
    }

    for (const file of plan.changedFiles) {
      if (await Bun.file(path.join(repositoryRoot, file)).exists()) {
        console.log(file)
      }
    }

    return
  }

  if (mode === 'prepare') {
    const prepareGo = await planGoPreparation(version)
    await prepareNpm(version, validated)
    await prepareGo()
    return
  }

  await checkGoRelease(version)
  if (mode === 'check') return

  const archives = await packWorkspace({
    graph: validated.graph,
    manifests: workspace.packages
  })

  if (mode === 'dry-run') {
    await dryRun(
      archives.map(item => item.name),
      version
    )

    return
  }

  const revision = await currentRevision()
  const publication = { version, archives }

  if (mode === 'inspect') {
    const state = await inspectRelease(publication, revision, releasePorts)
    console.log(JSON.stringify(state, null, 2))
    return
  }

  await resumeRelease(
    publication,
    revision,
    releasePorts,
    mode === 'publish' ? 'npm' : 'all'
  )
}

if (import.meta.main) await runRelease(Bun.argv.slice(2))
