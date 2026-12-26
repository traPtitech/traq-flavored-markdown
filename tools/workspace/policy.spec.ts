import { expect, test } from 'bun:test'

import { crateRestrictions } from './descriptor.ts'
import {
  type WorkspaceModule,
  validateCapabilities,
  validateModules
} from './policy.ts'

test('core and every plugin layer reject capabilities belonging to another stage', () => {
  for (const [root, forbidden] of [
    ['markdown-ast', 'markdown-parser'],
    ['markdown-parser', 'markdown-renderer'],
    ['markdown-codec', 'markdown-extractor'],
    ['markdown-commonmark-contracts', 'markdown-parser'],
    ['markdown-extensions-contracts', 'markdown-codec'],
    ['markdown-commonmark-text', 'markdown-parser'],
    ['markdown-extensions-text', 'markdown-codec'],
    ['markdown-extensions-syntax', 'markdown-renderer'],
    ['markdown-traq-extraction', 'markdown-parser'],
    ['traq-markdown-grammar', 'traq-markdown-processing'],
    ['traq-markdown-processing', 'traq-markdown-wire'],
    ['traq-markdown-wire', 'traq-markdown-wasm'],
    ['markdown-runtime-frame', 'markdown-parser'],
    ['markdown-runtime-frame', 'markdown-runtime-wire'],
    ['markdown-runtime-wire', 'markdown-runtime-abi-wasm'],
    ['markdown-runtime-wire', 'markdown-runtime-abi-c'],
    ['markdown-runtime-abi-c', 'markdown-runtime-abi-wasm'],
    ['markdown-runtime-abi-wasm', 'markdown-runtime-abi-c'],
    ['traq-markdown-wire', 'traq-markdown-c-api'],
    ['traq-markdown-wasm', 'traq-markdown-c-api'],
    ['traq-markdown-wasm', 'markdown-runtime-abi-c'],
    ['traq-markdown-c-api', 'traq-markdown-wasm'],
    ['traq-markdown-c-api', 'markdown-runtime-abi-wasm']
  ]) {
    expect(Object.hasOwn(crateRestrictions, root)).toBe(true)

    expect(() => validateCapabilities(root, new Set([forbidden]))).toThrow(
      'disallowed capability'
    )
  }
})

test('owner permissions and selected-root capabilities are independent policies', () => {
  expect(() =>
    validateModules([
      {
        name: 'markdown-ast',
        owner: 'core',
        dependencies: ['traq-markdown-processing']
      },
      { name: 'traq-markdown-processing', owner: 'sdk', dependencies: [] }
    ])
  ).toThrow('disallowed owner dependency')

  // A feature assembly can declare optional parser and renderer dependencies;
  // capability enforcement consumes only the dependencies enabled for one root.
  expect(() =>
    validateModules(
      [
        {
          name: 'traq-markdown-processing',
          owner: 'sdk',
          dependencies: ['features']
        },
        { name: 'features', owner: 'sdk', dependencies: ['markdown-parser'] },
        { name: 'markdown-parser', owner: 'core', dependencies: [] }
      ],
      false
    )
  ).not.toThrow()

  expect(() =>
    validateCapabilities(
      'traq-markdown-processing',
      new Set(['features', 'markdown-renderer'])
    )
  ).not.toThrow()

  expect(() =>
    validateCapabilities(
      'traq-markdown-processing',
      new Set(['features', 'markdown-parser'])
    )
  ).toThrow('disallowed capability dependency markdown-parser')
})

test('extensions and traQ can reuse CommonMark rules and contracts in one direction', () => {
  for (const plugin of ['extensions', 'traq'] as const) {
    const syntax: WorkspaceModule = {
      name: `markdown-${plugin}-syntax`,
      owner: `plugin-${plugin}`,
      dependencies: [
        'markdown-commonmark-contracts',
        'markdown-commonmark-syntax'
      ]
    }

    const commonmark = syntax.dependencies.map(name => ({
      name,
      owner: 'plugin-commonmark' as const,
      dependencies: []
    }))

    expect(() => validateModules([syntax, ...commonmark])).not.toThrow()

    expect(() =>
      validateModules([
        { ...syntax, dependencies: [] },
        {
          name: 'markdown-commonmark-syntax',
          owner: 'plugin-commonmark',
          dependencies: [syntax.name]
        }
      ])
    ).toThrow(`disallowed owner dependency ${syntax.name}`)
  }
})

test('each feature grants only its own engine to the traQ assembly', () => {
  const name = 'traq-markdown-features'
  const parser = new Set(['markdown-parser'])
  const renderer = new Set(['markdown-renderer'])

  expect(() => validateCapabilities(name, parser, ['syntax'])).not.toThrow()
  expect(() => validateCapabilities(name, renderer, ['text'])).not.toThrow()
  expect(() => validateCapabilities(name, renderer, ['syntax'])).toThrow(
    'markdown-renderer'
  )
  expect(() => validateCapabilities(name, parser, ['text'])).toThrow(
    'markdown-parser'
  )
  expect(() =>
    validateCapabilities(name, new Set(['markdown-extractor']), [
      'syntax',
      'text'
    ])
  ).toThrow('markdown-extractor')
})
