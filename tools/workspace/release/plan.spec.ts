import { expect, test } from 'bun:test'

import { releasePlan } from './plan.ts'
import { goVersion, parseVersion } from './version.ts'

test('release plans include Go metadata and generated files for the pinned revision', () => {
  const plan = releasePlan(
    parseVersion('v1.2.3-rc.1'),
    [
      { owner: 'core', name: 'core', directory: 'packages/core' },
      { owner: 'sdk', name: 'sdk', directory: 'packages/sdk' }
    ],
    ['generated.ts'],
    'abc'
  )

  expect(plan.changedFiles).toContain('go.mod')
  expect(plan.changedFiles).toContain('go.sum')
  expect(plan.sourceRevision).toBe('abc')
  expect(plan.changedFiles).toContain('generated.ts')
})

test('all release consumers use the same prerelease grammar', () => {
  expect(goVersion('v1.2.3-rc.1').npm).toBe('1.2.3-rc.1')

  for (const invalid of ['v1.2.3-01', 'v01.2.3', 'v1.2.3+build']) {
    expect(() => parseVersion(invalid)).toThrow()
  }
})
