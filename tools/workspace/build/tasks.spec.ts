import { expect, test } from 'bun:test'

import { type Task, runTasks } from './tasks.ts'

test('build tasks prepare shared prerequisites exactly once and detect cycles', async () => {
  const completed: string[] = []

  const tasks = new Map<string, Task>([
    [
      'contracts',
      {
        dependencies: [],

        run: async () => {
          completed.push('contracts')
        }
      }
    ],
    [
      'ts',
      {
        dependencies: ['contracts'],

        run: async () => {
          completed.push('ts')
        }
      }
    ],
    [
      'wasm',
      {
        dependencies: ['contracts'],

        run: async () => {
          completed.push('wasm')
        }
      }
    ]
  ])

  await runTasks(tasks, ['ts', 'wasm'])
  expect(completed).toEqual(['contracts', 'ts', 'wasm'])
  tasks.set('contracts', { dependencies: ['ts'], run: async () => {} })
  await expect(runTasks(tasks, ['ts'])).rejects.toThrow('Circular build task')
})

test('unreachable cycles stay outside a selective build', async () => {
  const completed: string[] = []
  const tasks = new Map<string, Task>([
    ['selected', { dependencies: ['compile'] }],
    [
      'compile',
      { dependencies: [], run: async () => completed.push('compile') }
    ],
    ['unused', { dependencies: ['unused'] }]
  ])

  await runTasks(tasks, ['selected'])
  expect(completed).toEqual(['compile'])
})

test('invalid targets and cycles fail before earlier tasks can clean dist', async () => {
  const completed: string[] = []
  const tasks = new Map<string, Task>([
    ['clean', { dependencies: [], run: async () => completed.push('clean') }],
    ['cycle', { dependencies: ['clean', 'cycle'], run: async () => {} }]
  ])

  await expect(runTasks(tasks, ['clean', 'missing'])).rejects.toThrow(
    'Unknown build task: missing'
  )
  await expect(runTasks(tasks, ['cycle'])).rejects.toThrow('cycle -> cycle')
  expect(completed).toEqual([])
})
