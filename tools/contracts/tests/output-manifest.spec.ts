import { mkdir, rm, stat, utimes } from 'node:fs/promises'
import path from 'node:path'

import { expect, test } from 'bun:test'

import {
  OutputManifest,
  applyOutputManifest,
  outputIndex,
  readOutputIndex
} from '../../workspace/generation/output-manifest.ts'
import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'

test('package files share the output namespace and stay within their owner', () => {
  const plan = new OutputManifest().addPackageFile(
    'sdk',
    'go/generated.go',
    'source'
  )

  expect(plan.outputs.get('packages/sdk/go/generated.go')?.owner).toBe('sdk')
  expect(() =>
    plan.add('sdk', 'packages/sdk/go/generated.go', 'other')
  ).toThrow('Duplicate generated output')

  expect(() => plan.addPackageFile('sdk', '../core/file.go', 'source')).toThrow(
    'Invalid generated output path'
  )
})

test('repeated generation keeps timestamps on unchanged compiler inputs', async () => {
  await withTempDirectory('manifest-stable-', async root => {
    const plan = new OutputManifest().add(
      'core',
      'generated.rs',
      '// generated\n'
    )
    await applyOutputManifest(root, plan)

    const paths = ['generated.rs', outputIndex].map(file =>
      path.join(root, file)
    )
    for (const file of paths) await utimes(file, 1000, 1000)

    await applyOutputManifest(root, plan)

    for (const file of paths) {
      expect((await stat(file)).mtimeMs).toBe(1000000)
    }
  })
})

test('output replacement removes retired managed files and preserves user files', async () => {
  await withTempDirectory('manifest-test-', async root => {
    await Bun.write(path.join(root, 'notes.txt'), 'user content')

    await applyOutputManifest(
      root,
      new OutputManifest().add('core', 'generated/old.txt', 'old')
    )

    await applyOutputManifest(
      root,
      new OutputManifest().add('core', 'generated/new.txt', 'new')
    )

    expect(await Bun.file(path.join(root, 'generated/old.txt')).exists()).toBe(
      false
    )

    expect(await Bun.file(path.join(root, 'generated/new.txt')).text()).toBe(
      'new'
    )

    expect(await Bun.file(path.join(root, 'notes.txt')).text()).toBe(
      'user content'
    )

    expect((await readOutputIndex(root)).outputs).toEqual([
      { owner: 'core', path: 'generated/new.txt' }
    ])
  })
})

test('output manifest rejects duplicate and escaping paths', () => {
  const plan = new OutputManifest().add('core', 'x.txt', 'x')
  expect(() => plan.add('core', 'x.txt', 'y')).toThrow('Duplicate')
  expect(() => plan.add('core', '../outside.txt', 'x')).toThrow('Invalid')
  expect(() => plan.add('sdk', 'X.txt', 'x')).toThrow('Duplicate')
})

test('merging plans reserves normalized paths across package owners', () => {
  const plugin = new OutputManifest().add(
    'plugin-traq',
    'nested/generated.ts',
    'x'
  )
  const plan = new OutputManifest().merge(plugin)
  expect(() => plan.add('sdk', 'Nested\\Generated.ts', 'y')).toThrow(
    'Duplicate'
  )
})

test('unmanaged files cannot be replaced or silently adopted', async () => {
  await withTempDirectory('manifest-unmanaged-', async root => {
    const pathA = path.join(root, 'a.txt')
    const notes = path.join(root, 'notes.txt')
    await Bun.write(notes, 'handwritten')

    for (const content of ['generated', 'handwritten']) {
      const plan = new OutputManifest()
        .add('core', 'a.txt', 'new')
        .add('core', 'notes.txt', content)

      await expect(applyOutputManifest(root, plan)).rejects.toThrow(
        'unmanaged output: notes.txt'
      )

      expect(await Bun.file(pathA).exists()).toBe(false)
      expect(await Bun.file(notes).text()).toBe('handwritten')
      expect((await readOutputIndex(root)).outputs).toEqual([])
    }
  })
})

test('ownership conflicts fail before changing any selected output', async () => {
  await withTempDirectory('manifest-conflict-', async root => {
    await applyOutputManifest(
      root,
      new OutputManifest().add('core', 'shared.txt', 'owned')
    )

    const plan = new OutputManifest()
      .add('sdk', 'new.txt', 'new')
      .add('sdk', 'shared.txt', 'replacement')

    await expect(applyOutputManifest(root, plan)).rejects.toThrow(
      'ownership conflict'
    )

    expect(await Bun.file(path.join(root, 'shared.txt')).text()).toBe('owned')
    expect(await Bun.file(path.join(root, 'new.txt')).exists()).toBe(false)

    expect((await readOutputIndex(root)).outputs).toEqual([
      { owner: 'core', path: 'shared.txt' }
    ])
  })
})

test('formatting failure preserves the previous complete output set', async () => {
  await withTempDirectory('manifest-format-', async root => {
    await applyOutputManifest(
      root,
      new OutputManifest().add('core', 'old.txt', 'old')
    )

    await expect(
      applyOutputManifest(
        root,
        new OutputManifest()
          .add('core', 'first.txt', 'first')
          .add('core', 'invalid.ts', 'export const =')
      )
    ).rejects.toThrow()

    expect(await Bun.file(path.join(root, 'old.txt')).text()).toBe('old')
    expect(await Bun.file(path.join(root, 'first.txt')).exists()).toBe(false)
  })
})

test('an empty selected owner retires its outputs and snapshots cannot mutate plans', async () => {
  await withTempDirectory('manifest-empty-', async root => {
    const plan = new OutputManifest().add('core', 'old.txt', 'old')
    const snapshot = plan.outputs as Map<string, unknown>
    snapshot.clear()
    expect(plan.outputs.size).toBe(1)
    await applyOutputManifest(root, plan)
    await applyOutputManifest(root, new OutputManifest().own('core'))
    expect(await Bun.file(path.join(root, 'old.txt')).exists()).toBe(false)
  })
})

test('resumes interrupted additions without claiming modified or unrelated files', async () => {
  await withTempDirectory('manifest-resume-', async root => {
    const old = path.join(root, 'old.txt')
    const added = path.join(root, 'added.txt')
    const initial = new OutputManifest().add('core', 'old.txt', 'old')
    const next = new OutputManifest().add('core', 'added.txt', 'generated')
    await applyOutputManifest(root, initial)

    // An obstructed retirement fails after the new file is installed.
    await rm(old)
    await mkdir(old)
    await expect(applyOutputManifest(root, next)).rejects.toThrow()
    expect(await Bun.file(added).text()).toBe('generated')
    expect((await readOutputIndex(root)).outputs).toEqual([
      { owner: 'core', path: 'old.txt' }
    ])

    await rm(old, { recursive: true })
    const other = new OutputManifest().add('sdk', 'added.txt', 'generated')
    await expect(applyOutputManifest(root, other)).rejects.toThrow(
      'same output plan'
    )

    await Bun.write(added, 'handwritten')
    await expect(applyOutputManifest(root, next)).rejects.toThrow(
      'unmanaged output'
    )
    expect(await Bun.file(added).text()).toBe('handwritten')

    await Bun.write(added, 'generated')
    await applyOutputManifest(root, next)
    expect((await readOutputIndex(root)).outputs).toEqual([
      { owner: 'core', path: 'added.txt' }
    ])
    await applyOutputManifest(root, initial)
  })
})
