import { expect, test } from 'bun:test'

import { pluginOwners } from '../descriptor.ts'
import { generate } from '../generate.ts'
import { createBindingGeneration } from './bindings.ts'
import { bindingOwners, bindingPlanner } from './registry.ts'

test('binding generation shares one lazy runtime export per build', async () => {
  let exports = 0
  const exportContract = async () => 'contracts-' + ++exports
  const first = createBindingGeneration(exportContract)
  const second = createBindingGeneration(exportContract)
  expect(exports).toBe(0)

  const shared = first.runtimeContract()
  expect(first.runtimeContract()).toBe(shared)
  expect(await shared).toBe('contracts-1')
  expect(await second.runtimeContract()).toBe('contracts-2')
})

test('plugin bindings are automatic and only contract readers accept a directory', () => {
  for (const owner of pluginOwners) {
    expect(bindingOwners).toContain(owner)
    expect(bindingPlanner(owner).input).toBe('none')
  }

  expect(bindingPlanner('sdk', 'custom').input).toBe('optional')
  expect(bindingPlanner('runtime-traq', 'custom').input).toBe('runtime')
  expect(() => bindingPlanner('editor-core')).toThrow('No binding generator')
})

test('invalid binding requests fail before exporting or applying output', async () => {
  const generation = createBindingGeneration(async () => {
    throw new Error('Unexpected export')
  })

  await expect(
    generation.generateBindings({ input: 'custom' })
  ).rejects.toThrow('requires a binding owner')
  await expect(generation.planBindings('core', 'custom')).rejects.toThrow(
    'does not accept'
  )
  await expect(
    generate(['--bindings', 'plugin-traq', 'custom'])
  ).rejects.toThrow('does not accept')
  await expect(generate(['--bindings', 'editor-core'])).rejects.toThrow(
    'usage:'
  )
  await expect(
    generate(['--bindings', 'sdk', 'custom', 'extra'])
  ).rejects.toThrow('usage:')
})
