import { expect, test } from 'bun:test'

import { releasePlan } from './plan.ts'
import {
  type ReleasePorts,
  inspectRelease,
  resumeRelease
} from './publication.ts'
import { goVersion, parseVersion } from './version.ts'

test('release resume checks remote state and only completes missing actions', async () => {
  const plan = releasePlan(
    parseVersion('v1.2.3-rc.1'),
    [
      { owner: 'core', name: 'core', directory: 'packages/core' },
      { owner: 'sdk', name: 'sdk', directory: 'packages/sdk' }
    ],
    ['generated.ts'],
    'abc'
  )

  const events: string[] = []

  const ports: ReleasePorts = {
    publishedIntegrity: async name =>
      name === 'core' ? 'sha512-fixture' : undefined,
    archiveIntegrity: async () => 'sha512-fixture',
    tagRevision: async tag => (tag === 'v1.2.3-rc.1' ? 'abc' : undefined),

    publishPackage: async name => {
      events.push('npm:' + name)
    },

    publishTag: async tag => {
      events.push('tag:' + tag)
    }
  }

  await expect(
    resumeRelease(plan, 'abc', {
      ...ports,
      archiveIntegrity: async () => 'sha512-wrong'
    })
  ).rejects.toThrow(/archive differs/)
  expect(events).toEqual([])
  await resumeRelease(plan, 'abc', ports)
  expect(events).toEqual(['npm:sdk'])
  expect(plan.changedFiles).toContain('go.mod')
  expect(plan.changedFiles).toContain('go.sum')
  events.length = 0
  await resumeRelease(plan, 'abc', {
    ...ports,
    tagRevision: async () => undefined
  })
  expect(events).toEqual(['npm:sdk', 'tag:v1.2.3-rc.1'])

  events.length = 0
  await resumeRelease(
    plan,
    'abc',
    { ...ports, tagRevision: async () => undefined },
    'npm'
  )

  expect(events).toEqual(['npm:sdk'])
  expect(plan.sourceRevision).toBe('abc')
  expect(plan.changedFiles).toContain('generated.ts')

  await expect(inspectRelease(plan, 'wrong', ports)).rejects.toThrow(
    'expected wrong'
  )
})

test('all release consumers use the same prerelease grammar', () => {
  expect(goVersion('v1.2.3-rc.1').npm).toBe('1.2.3-rc.1')

  for (const invalid of ['v1.2.3-01', 'v01.2.3', 'v1.2.3+build']) {
    expect(() => parseVersion(invalid)).toThrow()
  }
})
