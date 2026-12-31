import type { Version } from './version.ts'

type Publication = {
  version: Version
  archives: readonly { name: string; integrity: string }[]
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
  localTagRevision(tag: string): Promise<string | undefined>
  tagRevision(tag: string): Promise<string | undefined>
  publishPackage(name: string, version: Version): Promise<void>
  publishTag(tag: string, revision: string): Promise<void>
}

export async function checkLocalTag(
  ports: Pick<ReleasePorts, 'localTagRevision'>,
  tag: string,
  revision: string
) {
  const local = await ports.localTagRevision(tag)
  if (local !== undefined && local !== revision) {
    throw new Error(`Local tag ${tag} points to ${local}, expected ${revision}`)
  }

  return local
}

export async function inspectRelease(
  plan: Publication,
  revision: string,
  ports: Pick<ReleasePorts, 'publishedIntegrity' | 'tagRevision'>
): Promise<ReleaseState> {
  const state: ReleaseState = { revision, completed: [], pending: [] }

  for (const item of plan.archives) {
    const action: ReleaseAction = { kind: 'npm', name: item.name }
    const published = await ports.publishedIntegrity(
      item.name,
      plan.version.npm
    )
    if (published === undefined) {
      state.pending.push(action)
      continue
    }

    if (item.integrity !== published) {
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

  const tags = current ? state.completed : state.pending
  tags.push({ kind: 'tag', name: tag })

  return state
}

/** Re-inspect services on every run; only missing actions are executed. */
export async function resumeRelease(
  plan: Publication,
  revision: string,
  ports: ReleasePorts,
  scope: 'npm' | 'all' = 'all'
) {
  const state = await inspectRelease(plan, revision, ports)

  if (scope === 'all' && state.pending.some(action => action.kind === 'tag')) {
    await checkLocalTag(ports, plan.version.tag, revision)
  }

  for (const action of state.pending) {
    if (action.kind === 'npm') {
      await ports.publishPackage(action.name, plan.version)
    } else if (scope === 'all') {
      await ports.publishTag(action.name, revision)
    }
  }

  return state
}
