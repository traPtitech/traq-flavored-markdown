import { expect, test } from 'bun:test'

import {
  type ReleasePorts,
  inspectRelease,
  resumeRelease
} from './publication.ts'
import { goVersion } from './version.ts'

test('release resume checks remote state and only completes missing actions', async () => {
  const plan = {
    version: goVersion('v1.2.3-rc.1'),
    archives: [
      { name: 'core', integrity: 'sha512-fixture' },
      { name: 'sdk', integrity: 'sha512-sdk' }
    ]
  }

  const events: string[] = []

  const ports: ReleasePorts = {
    publishedIntegrity: async name =>
      name === 'core' ? 'sha512-fixture' : undefined,
    localTagRevision: async () => undefined,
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
      publishedIntegrity: async name =>
        name === 'sdk' ? 'sha512-wrong' : undefined
    })
  ).rejects.toThrow(/archive differs/)

  await expect(
    resumeRelease(plan, 'abc', {
      ...ports,
      tagRevision: async () => undefined,
      localTagRevision: async () => 'other'
    })
  ).rejects.toThrow('Local tag v1.2.3-rc.1 points to other')

  expect(events).toEqual([])
  await resumeRelease(plan, 'abc', ports)
  expect(events).toEqual(['npm:sdk'])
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
    {
      ...ports,
      tagRevision: async () => undefined,
      localTagRevision: async () => 'other'
    },
    'npm'
  )

  expect(events).toEqual(['npm:sdk'])

  await expect(inspectRelease(plan, 'wrong', ports)).rejects.toThrow(
    'expected wrong'
  )
})
