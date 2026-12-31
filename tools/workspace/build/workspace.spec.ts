import { cp } from 'node:fs/promises'
import path from 'node:path'

import { expect, test } from 'bun:test'

import { dependencyGraph } from '../dependency-graph.ts'
import type { NpmOwner } from '../descriptor.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { repositoryRoot } from '../paths.ts'
import { workspaceTasks } from './plan.ts'
import { runTasks } from './tasks.ts'
import { readBuildGraph } from './workspace.ts'

test('selective builds generate only artifacts reachable from the requested package', async () => {
  const graph = await readBuildGraph()
  const calls: string[] = []

  const tasks = workspaceTasks(graph, {
    contracts: async name => {
      calls.push(`contracts:${name}`)
    },

    prepare: async name => {
      calls.push(`prepare:${name}`)
    },

    typescript: async name => {
      calls.push(`typescript:${name}`)
    },

    styles: async name => {
      calls.push(`styles:${name}`)
    },

    wasm: async () => {
      calls.push('wasm:runtime-traq')
    }
  })

  await runTasks(tasks, ['build:core'])
  expect(calls).toEqual(['contracts:core', 'prepare:core', 'typescript:core'])
  calls.length = 0
  await runTasks(tasks, ['build:plugin-extensions'])
  expect(calls).not.toContain('contracts:plugin-traq')
  expect(calls).not.toContain('contracts:sdk')
  expect(calls.filter(call => call === 'contracts:core')).toHaveLength(1)

  expect(calls).not.toContain('typescript:plugin-commonmark')

  expect(calls).toContain('styles:plugin-extensions')
  expect(calls.indexOf('typescript:plugin-extensions')).toBeGreaterThan(
    calls.indexOf('typescript:core')
  )
  calls.length = 0
  await runTasks(tasks, ['build:sdk'])
  expect(calls.filter(call => call === 'prepare:sdk')).toHaveLength(1)

  expect(calls).not.toContain('contracts:runtime-traq')
  expect(calls).not.toContain('wasm:runtime-traq')
  expect(calls).not.toContain('styles:profile-traq')

  calls.length = 0
  await runTasks(tasks, ['build:editor-vue'])
  expect(calls).toContain('typescript:editor-core')
  expect(calls).toContain('styles:editor-engine')
  expect(calls.filter(call => call.startsWith('contracts:'))).toEqual([
    'contracts:core'
  ])

  expect(calls.indexOf('styles:editor-vue')).toBeGreaterThan(
    calls.indexOf('styles:editor-engine')
  )

  expect(calls).not.toContain('typescript:profile-traq')
  expect(calls).not.toContain('typescript:sdk')
  expect(calls).not.toContain('typescript:editor-traq')
  expect(calls).not.toContain('wasm:runtime-traq')

  calls.length = 0
  await runTasks(tasks, ['build:profile-traq'])

  expect(calls).toContain('styles:plugin-traq')
  expect(calls).toContain('styles:plugin-extensions')
  expect(calls).not.toContain('typescript:editor-core')
  expect(calls).not.toContain('typescript:editor-engine')

  expect(calls.indexOf('styles:profile-traq')).toBeGreaterThan(
    calls.indexOf('styles:plugin-traq')
  )

  expect(calls).not.toContain('wasm:runtime-traq')

  calls.length = 0
  await runTasks(tasks, ['build:editor-traq'])
  expect(calls).toContain('typescript:profile-traq')
  expect(calls).toContain('typescript:editor-core')
  expect(calls).not.toContain('typescript:editor-engine')
  expect(calls).not.toContain('typescript:editor-vue')
  expect(calls).not.toContain('wasm:runtime-traq')

  calls.length = 0
  await runTasks(tasks, ['build:runtime-traq'])

  expect(calls.filter(name => name === 'wasm:runtime-traq')).toHaveLength(1)

  for (const prerequisite of [
    'contracts:sdk',
    'contracts:runtime-traq',
    'prepare:runtime-traq',
    'typescript:core'
  ]) {
    expect(calls).toContain(prerequisite)
    expect(calls.indexOf('wasm:runtime-traq')).toBeGreaterThan(
      calls.indexOf(prerequisite)
    )
  }

  expect(calls).toContain('styles:profile-traq')
  expect(calls).toContain('styles:runtime-traq')
  expect(calls).not.toContain('typescript:editor-core')
  expect(calls).not.toContain('typescript:editor-traq')
})

test('TypeScript builds follow package dependencies using committed bindings', async () => {
  const graph = dependencyGraph<NpmOwner>([
    ['editor-engine', ['editor-core']],
    ['editor-core', ['core']],
    ['core', []],
    ['sdk', ['core']]
  ])
  const compiled: NpmOwner[] = []
  const unexpected = async () => {
    throw new Error('Unexpected artifact task')
  }
  const tasks = workspaceTasks(
    {
      ...graph,
      styles: new Set(['editor-engine']),
      bindings: new Set(['core', 'sdk'])
    },
    {
      prepare: async () => {},
      typescript: async name => compiled.push(name),
      contracts: unexpected,
      styles: unexpected,
      wasm: unexpected
    },
    'typescript'
  )

  await runTasks(tasks, ['typescript:editor-engine', 'typescript:core'])
  expect(compiled).toEqual(['core', 'editor-core', 'editor-engine'])
})

test('SDK bootstrap and profile planning work without runtime sources or built packages', async () => {
  await withTempDirectory('build-bootstrap-', async root => {
    for (const directory of [
      'tools/workspace',
      'tools/contracts',
      'tools/infrastructure',
      'packages/profiles/traq/scripts',
      'packages/sdk/scripts',
      'packages/sdk/typescript/src/generated'
    ]) {
      await cp(
        path.join(repositoryRoot, directory),
        path.join(root, directory),
        { recursive: true }
      )
    }

    const child = Bun.spawn(
      [
        Bun.argv[0],
        '--no-install',
        '--eval',
        `
          import assert from 'node:assert/strict'
          import { mock } from 'bun:test'

          const recipe = { order: 'test', plugins: [] }
          mock.module('./tools/workspace/infrastructure/cargo.ts', () => ({
            cargo(action,args) {
              assert.equal(action, 'run')
              assert.ok(args.includes('traq-markdown-grammar'))

              return {
                json() { return { minimal: recipe, commonmark: recipe, v1: recipe } }
              }
            }
          }))
          mock.module('./tools/contracts/io/io.ts', () => ({
            readManifest() { throw new Error('Unexpected runtime manifest') }
          }))

          const { createBindingGeneration } = await import('./tools/workspace/generation/bindings.ts')
          const { buildWorkspace } = await import('./tools/workspace/build/workspace.ts')
          const { planSdkBindings } = await import('./packages/sdk/scripts/generate-bindings.ts')
          assert.equal(typeof buildWorkspace, 'function')
          assert.equal(typeof planSdkBindings, 'function')

          const profile = await createBindingGeneration().planBindings('profile-traq')
          assert.deepEqual([...profile.owners], ['profile-traq'])
          assert.equal(profile.outputs.size, 3)
        `
      ],
      { cwd: root, stdout: 'pipe', stderr: 'pipe' }
    )

    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ])

    expect({ exitCode, stdout, stderr }).toEqual({
      exitCode: 0,
      stdout: '',
      stderr: ''
    })
  })
})
