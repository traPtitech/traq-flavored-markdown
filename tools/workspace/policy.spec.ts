import { expect, test } from 'bun:test'

import { crateRestrictions } from './crate-policy.ts'
import {
  type WorkspaceModule,
  cargoDependencies,
  validateCapabilities,
  validateModules
} from './policy.ts'

test('wire layout generation is isolated from runtime capability checks', () => {
  const nodes = { name: 'traq-markdown-nodes', kind: 'build', optional: false }
  const json = { ...nodes, name: 'serde_json' }
  const runtime = { ...nodes, kind: null }

  expect(
    cargoDependencies('traq-markdown-wire', [nodes, json, runtime])
  ).toEqual([nodes.name])
  expect(() => cargoDependencies('markdown-ast', [nodes])).toThrow(
    'disallowed build dependency'
  )
  expect(() =>
    cargoDependencies('traq-markdown-wire', [
      { ...nodes, name: 'markdown-parser' }
    ])
  ).toThrow('disallowed build dependency')
})

test('contract libraries stay optional and CLI dependencies stay outside production', () => {
  const library = {
    name: 'markdown-contract-export',
    kind: null,
    optional: true
  }
  const cli = { ...library, name: 'markdown-contract-cli' }
  const nodes = 'traq-markdown-nodes'

  expect(cargoDependencies(nodes, [library])).toEqual([])
  expect(() =>
    cargoDependencies(nodes, [{ ...library, optional: false }])
  ).toThrow('disallowed contract dependency')
  expect(() => cargoDependencies('markdown-parser', [library])).toThrow(
    'disallowed contract dependency'
  )
  expect(() => cargoDependencies(nodes, [cli])).toThrow(
    'disallowed CLI dependency'
  )
  expect(() => cargoDependencies(nodes, [{ ...cli, kind: 'build' }])).toThrow(
    'disallowed build dependency'
  )
  expect(() => validateCapabilities(nodes, new Set([library.name]))).toThrow(
    'contract tooling'
  )
})

test('core and every plugin layer reject capabilities belonging to another stage', () => {
  for (const [root, forbidden] of [
    ['markdown-ast', 'markdown-parser'],
    ['markdown-parser', 'markdown-renderer'],
    ['markdown-grammar', 'markdown-codec'],
    ['markdown-grammar', 'markdown-renderer'],
    ['markdown-grammar', 'traq-markdown-grammar'],
    ['markdown-output', 'markdown-codec'],
    ['markdown-output', 'markdown-renderer'],
    ['markdown-output', 'markdown-runtime-wire'],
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

function expectRejectedCoreDependency(
  name: string,
  owner: WorkspaceModule['owner'],
  forbidden: string
) {
  const dependent = { name, owner, dependencies: [forbidden] }
  const dependency: WorkspaceModule = {
    name: forbidden,
    owner: 'core',
    dependencies: []
  }
  const message = name + ': disallowed capability dependency ' + forbidden

  expect(() => validateModules([dependent, dependency], false)).toThrow(message)
  expect(() => validateCapabilities(name, new Set([forbidden]))).toThrow(
    message
  )
}

test('lower layers reject grammar and output even as disabled optional dependencies', () => {
  for (const [name, owner] of [
    ['markdown-ast', 'core'],
    ['markdown-definitions', 'core'],
    ['markdown-definitions-derive', 'core'],
    ['markdown-parser', 'core'],
    ['markdown-codec', 'core'],
    ['markdown-renderer', 'core'],
    ['markdown-extractor', 'core'],
    ['markdown-syntax', 'syntax-support'],
    ['markdown-commonmark-contracts', 'plugin-commonmark'],
    ['markdown-commonmark-syntax', 'plugin-commonmark'],
    ['markdown-extensions-syntax', 'plugin-extensions'],
    ['markdown-traq-syntax', 'plugin-traq'],
    ['markdown-commonmark-text', 'plugin-commonmark'],
    ['markdown-traq-extraction', 'plugin-traq'],
    ['traq-markdown-processing', 'profile-traq'],
    ['markdown-runtime-wire', 'protocol'],
    ['markdown-runtime-frame', 'protocol'],
    ['markdown-runtime-abi-c', 'protocol']
  ] as const) {
    expectRejectedCoreDependency(name, owner, 'markdown-grammar')
    expectRejectedCoreDependency(name, owner, 'markdown-output')
  }
})

test('grammar resolution and output preparation remain independent', () => {
  expectRejectedCoreDependency('markdown-grammar', 'core', 'markdown-output')
  expectRejectedCoreDependency('markdown-output', 'core', 'markdown-grammar')
})

test('profiles and runtimes can compose grammars from parser rules', () => {
  const grammar: WorkspaceModule = {
    name: 'markdown-grammar',
    owner: 'core',
    dependencies: ['markdown-parser', 'markdown-definitions']
  }

  for (const [name, owner] of [
    ['markdown-commonmark-features', 'profile-commonmark'],
    ['markdown-standard-features', 'profile-standard'],
    ['markdown-standard-runtime', 'runtime-standard'],
    ['traq-markdown-grammar', 'runtime-traq'],
    ['markdown-runtime', 'protocol'],
    ['markdown-runtime-abi-wasm', 'protocol']
  ] as const) {
    expect(() =>
      validateModules([
        { name, owner, dependencies: [grammar.name] },
        grammar,
        {
          name: 'markdown-parser',
          owner: 'core',
          dependencies: ['markdown-definitions']
        },
        { name: 'markdown-definitions', owner: 'core', dependencies: [] }
      ])
    ).not.toThrow()
  }
})

test('profiles and protocol adapters reject native output dependencies', () => {
  for (const [name, owner] of [
    ['markdown-commonmark-features', 'profile-commonmark'],
    ['markdown-standard-features', 'profile-standard'],
    ['traq-markdown-features', 'profile-traq'],
    ['traq-markdown-grammar', 'runtime-traq'],
    ['traq-markdown-wire', 'runtime-traq'],
    ['traq-markdown-wasm', 'runtime-traq'],
    ['traq-markdown-c-api', 'runtime-traq'],
    ['markdown-runtime', 'protocol'],
    ['markdown-runtime-abi-wasm', 'protocol']
  ] as const) {
    expectRejectedCoreDependency(name, owner, 'markdown-output')
  }
})

test('native runtimes combine grammar and output without a protocol dependency', () => {
  for (const [name, owner] of [
    ['traq-markdown', 'runtime-traq'],
    ['markdown-standard-runtime', 'runtime-standard']
  ] as const) {
    expect(() =>
      validateModules([
        { name, owner, dependencies: ['markdown-grammar', 'markdown-output'] },
        {
          name: 'markdown-grammar',
          owner: 'core',
          dependencies: ['markdown-parser']
        },
        {
          name: 'markdown-output',
          owner: 'core',
          dependencies: ['markdown-parser']
        },
        {
          name: 'markdown-parser',
          owner: 'core',
          dependencies: ['markdown-ast']
        },
        { name: 'markdown-ast', owner: 'core', dependencies: [] }
      ])
    ).not.toThrow()

    for (const protocol of [
      'markdown-runtime',
      'markdown-runtime-wire',
      'markdown-runtime-frame'
    ]) {
      expect(() => validateCapabilities(name, new Set([protocol]))).toThrow(
        name + ': disallowed capability dependency ' + protocol
      )
    }
  }
})

test('the native traQ entry point rejects transitive dependencies on wire types', () => {
  expect(() =>
    validateModules([
      {
        name: 'traq-markdown',
        owner: 'runtime-traq',
        dependencies: ['traq-markdown-grammar']
      },
      {
        name: 'traq-markdown-grammar',
        owner: 'runtime-traq',
        dependencies: ['markdown-runtime-wire']
      },
      { name: 'markdown-runtime-wire', owner: 'protocol', dependencies: [] }
    ])
  ).toThrow(
    'traq-markdown: disallowed capability dependency markdown-runtime-wire'
  )
})

test('profiles stay independent of protocol crates', () => {
  for (const owner of [
    'profile-commonmark',
    'profile-standard',
    'profile-traq'
  ] as const) {
    expect(() =>
      validateModules(
        [
          { name: 'profile', owner, dependencies: ['markdown-runtime-wire'] },
          { name: 'markdown-runtime-wire', owner: 'protocol', dependencies: [] }
        ],
        false
      )
    ).toThrow('disallowed owner dependency markdown-runtime-wire')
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

  const processing: WorkspaceModule = {
    name: 'traq-markdown-processing',
    owner: 'profile-traq',
    dependencies: ['traq-markdown-features']
  }

  const features: WorkspaceModule = {
    name: 'traq-markdown-features',
    owner: 'profile-traq',
    dependencies: ['markdown-parser', 'markdown-renderer']
  }

  const engines = features.dependencies.map(name => ({
    name,
    owner: 'core' as const,
    dependencies: []
  }))

  expect(() =>
    validateModules([processing, features, ...engines], false)
  ).not.toThrow()

  expect(() =>
    validateModules(
      [{ ...processing, dependencies: ['markdown-parser'] }, ...engines],
      false
    )
  ).toThrow('disallowed capability dependency markdown-parser')

  expect(() =>
    validateCapabilities(
      'traq-markdown-processing',
      new Set([features.name, 'markdown-renderer'])
    )
  ).not.toThrow()

  expect(() =>
    validateCapabilities(
      'traq-markdown-processing',
      new Set([features.name, 'markdown-parser'])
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

test('only the syntax feature grants grammar composition to the traQ feature assembly', () => {
  const name = 'traq-markdown-features'
  const grammar = new Set(['markdown-grammar'])

  expect(() =>
    validateModules(
      [
        { name, owner: 'profile-traq', dependencies: [...grammar] },
        { name: 'markdown-grammar', owner: 'core', dependencies: [] }
      ],
      false
    )
  ).not.toThrow()

  expect(() => validateCapabilities(name, grammar)).toThrow('markdown-grammar')
  expect(() => validateCapabilities(name, grammar, ['text'])).toThrow(
    'markdown-grammar'
  )
  expect(() => validateCapabilities(name, grammar, ['syntax'])).not.toThrow()
  expect(() =>
    validateCapabilities(name, grammar, ['syntax', 'text'])
  ).not.toThrow()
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
