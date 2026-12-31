import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

import { expect, test } from 'bun:test'

import {
  goModules,
  publishedGoModule,
  readGoWorkspace
} from './go-workspace.ts'
import { withTempDirectory } from './infrastructure/temp-directory.ts'
import { repositoryRoot } from './paths.ts'
import { runGoRelease } from './release-go.ts'
import { validateGoMod, validateGoWork } from './release/go.ts'

const repository = publishedGoModule.path
const workspaceDirectories = goModules.map(module => module.directory)

test('Go module validation rejects stale versions and replacements', async () => {
  const [, original] = await readGoWorkspace()
  const manifest = {
    ...original.manifest,
    Require: [{ Path: repository, Version: 'v0.1.4' }],
    Replace: null
  }
  expect(() => validateGoMod({ ...original, manifest }, 'v0.1.4')).not.toThrow()
  manifest.Require[0].Version = 'v0.0.0-00010101000000-000000000000'
  expect(() => validateGoMod({ ...original, manifest }, 'v0.1.4')).toThrow(
    'Go dependencies'
  )
  expect(() =>
    validateGoMod(
      { ...original, manifest: { ...manifest, Replace: [{}] } },
      'v0.1.4'
    )
  ).toThrow('module-local replacements')
})

test('workspace replacement must point at the root module', () => {
  const workspace = {
    Use: workspaceDirectories.map(directory => ({
      DiskPath: directory === '.' ? '.' : './' + directory
    })),
    Replace: [
      { Old: { Path: repository, Version: 'v0.1.4' }, New: { Path: '.' } }
    ]
  }
  expect(() => validateGoWork(workspace, 'v0.1.4')).not.toThrow()
  workspace.Replace[0].Old.Version = 'v0.1.3'
  expect(() => validateGoWork(workspace, 'v0.1.4')).toThrow(
    'go.work replacements'
  )
})

test('Go release refuses v2 until module paths have a major suffix', async () => {
  await expect(runGoRelease(['v2.0.0', '--check'])).rejects.toThrow(
    'versioned module path'
  )
})

test('Go release preparation synchronizes all module and workspace versions', async () => {
  const publishedModules = [repository]
  await withTempDirectory('markdown-go-release-', async root => {
    await copyFile(
      path.join(repositoryRoot, 'go.work'),
      path.join(root, 'go.work')
    )

    for (const directory of workspaceDirectories) {
      await mkdir(path.join(root, directory), { recursive: true })

      for (const filename of ['go.mod', 'go.sum']) {
        const source = path.join(repositoryRoot, directory, filename)

        if (filename === 'go.mod' || (await Bun.file(source).exists())) {
          await copyFile(source, path.join(root, directory, filename))
        }
      }
    }

    const workFile = path.join(root, 'go.work')
    const work = await Bun.file(workFile).text()
    const example = path.join(root, 'examples/traq/go/go.mod')
    const before = await Bun.file(example).text()

    await Bun.write(workFile, work + '\nreplace example.org/other => ./other\n')

    await expect(runGoRelease(['v0.1.4', '--prepare'], root)).rejects.toThrow(
      'Unexpected go.work replacement'
    )

    expect(await Bun.file(example).text()).toBe(before)

    await Bun.write(workFile, work)
    await runGoRelease(['v0.1.4', '--prepare'], root)
    await runGoRelease(['v0.1.4', '--check'], root)

    expect(await Bun.file(path.join(root, 'go.work')).text()).toContain(
      repository + ' v0.1.4 => .'
    )

    expect(
      await Bun.file(path.join(root, 'examples/traq/go/go.mod')).text()
    ).toContain(`${repository} v0.1.4`)

    expect(
      await Bun.file(path.join(root, 'examples/traq/go/go.sum')).text()
    ).not.toContain('v0.0.0-20260909')

    const list = Bun.spawn(['go', 'list', '-m', ...publishedModules], {
      cwd: path.join(root, 'examples/traq/go'),
      env: { ...Bun.env, GOWORK: path.join(root, 'go.work'), GOPROXY: 'off' },
      stdout: 'pipe',
      stderr: 'pipe'
    })

    const [modules, diagnostics, exitCode] = await Promise.all([
      new Response(list.stdout).text(),
      new Response(list.stderr).text(),
      list.exited
    ])

    expect(diagnostics).toBe('')
    expect(exitCode).toBe(0)
    expect(modules.trim().split(/\r?\n/)).toEqual(publishedModules)
  })
})
