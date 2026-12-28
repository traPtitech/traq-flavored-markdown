/** Ownership is architectural policy; manifest order and publication peers are not. */
export const owners = {
  core: { directory: 'packages/core', allows: [] },
  protocol: { directory: 'packages/protocol', allows: ['core'] },
  'syntax-support': { directory: 'packages/syntax-support', allows: ['core'] },
  'plugin-commonmark': {
    directory: 'packages/plugins/commonmark',
    allows: ['core', 'syntax-support']
  },
  'plugin-extensions': {
    directory: 'packages/plugins/extensions',
    allows: ['core', 'syntax-support', 'plugin-commonmark']
  },
  'plugin-traq': {
    directory: 'packages/plugins/traq',
    allows: ['core', 'syntax-support', 'plugin-commonmark']
  },
  'profile-commonmark': {
    directory: 'packages/profiles/commonmark',
    allows: ['core', 'plugin-commonmark']
  },
  'profile-standard': {
    directory: 'packages/profiles/standard',
    allows: ['core', 'profile-commonmark', 'plugin-extensions']
  },
  'profile-traq': {
    directory: 'packages/profiles/traq',
    allows: [
      'core',
      'syntax-support',
      'plugin-commonmark',
      'plugin-extensions',
      'plugin-traq',
      'profile-commonmark',
      'profile-standard',
      'sdk'
    ]
  },
  sdk: {
    directory: 'packages/sdk',
    allows: ['core', 'protocol']
  },
  'runtime-standard': {
    directory: 'packages/runtimes/standard',
    allows: [
      'core',
      'profile-commonmark',
      'profile-standard',
      'plugin-commonmark',
      'plugin-extensions'
    ]
  },
  'runtime-traq': {
    directory: 'packages/runtimes/traq',
    allows: [
      'core',
      'protocol',
      'syntax-support',
      'sdk',
      'profile-commonmark',
      'profile-traq',
      'plugin-commonmark',
      'plugin-extensions',
      'plugin-traq'
    ]
  },
  'editor-core': {
    directory: 'packages/editor/core',
    allows: ['core']
  },
  'editor-engine': {
    directory: 'packages/editor/engine',
    allows: ['editor-core']
  },
  'editor-traq': {
    directory: 'packages/editor/traq',
    allows: ['core', 'editor-core', 'profile-traq']
  },
  'editor-vue': {
    directory: 'packages/editor/vue',
    allows: ['editor-core', 'editor-engine']
  }
} as const

export type WorkspaceOwner = keyof typeof owners
export const workspaceOwners = Object.keys(owners) as WorkspaceOwner[]

export const npmPackages = {
  core: 'core',
  'plugin-commonmark': 'plugin-commonmark',
  'plugin-extensions': 'plugin-extensions',
  'plugin-traq': 'plugin-traq',
  sdk: 'sdk',
  'editor-core': 'editor-core',
  'profile-traq': 'profile-traq',
  'runtime-traq': 'traq',
  'editor-engine': 'editor',
  'editor-traq': 'editor-traq',
  'editor-vue': 'editor-vue'
} as const satisfies Partial<Record<WorkspaceOwner, string>>

export type PackageName = keyof typeof npmPackages
export const packageNames = Object.keys(npmPackages) as PackageName[]

export const bindingOwners = [
  'core',
  'plugin-commonmark',
  'plugin-extensions',
  'plugin-traq',
  'profile-traq',
  'sdk',
  'runtime-traq'
] as const satisfies readonly PackageName[]

export const hasBindings = (
  name: string
): name is (typeof bindingOwners)[number] =>
  bindingOwners.some(owner => owner === name)

export function allowsOwner(
  source: WorkspaceOwner,
  destination: WorkspaceOwner
) {
  return (
    source === destination ||
    owners[source].allows.some(owner => owner === destination)
  )
}

/** Capability boundaries apply to every production crate, including plugin layers. */
const engines = [
  'markdown-parser',
  'markdown-codec',
  'markdown-renderer',
  'markdown-extractor'
] as const

const transports = ['traq-markdown-wasm', 'traq-markdown-c-api'] as const
const abis = ['markdown-runtime-abi-wasm', 'markdown-runtime-abi-c'] as const
const protocolCrates = [
  'markdown-runtime',
  'markdown-runtime-frame',
  'markdown-runtime-wire',
  ...abis
] as const
const assemblies = [
  'traq-markdown-grammar',
  'traq-markdown-nodes',
  'traq-markdown-processing',
  'traq-markdown-wire',
  ...transports
] as const

export const grammarCrate = 'markdown-grammar'
const outputCrate = 'markdown-output'
const isolatedCapabilities = [
  ...engines,
  grammarCrate,
  outputCrate,
  ...assemblies
]

const without = (names: readonly string[], ...allowed: string[]) =>
  names.filter(name => !allowed.includes(name))

const restrictions: Record<string, readonly string[]> = {}
restrictions['markdown-syntax'] = without(
  isolatedCapabilities,
  'markdown-parser'
)

for (const name of [
  'markdown-ast',
  'markdown-definitions',
  'markdown-definitions-derive'
]) {
  restrictions[name] = isolatedCapabilities
}

for (const name of engines) {
  restrictions[name] = without(isolatedCapabilities, name)
}

for (const name of [grammarCrate, outputCrate]) {
  restrictions[name] = [
    ...without(isolatedCapabilities, name, 'markdown-parser'),
    ...protocolCrates
  ]
}

for (const plugin of ['commonmark', 'extensions', 'traq']) {
  restrictions['markdown-' + plugin + '-contracts'] = isolatedCapabilities
  restrictions['markdown-' + plugin + '-text'] = without(
    isolatedCapabilities,
    'markdown-renderer'
  )
  restrictions['markdown-' + plugin + '-syntax'] = without(
    isolatedCapabilities,
    'markdown-parser'
  )
}

restrictions['markdown-traq-extraction'] = without(
  isolatedCapabilities,
  'markdown-extractor'
)

restrictions['traq-markdown'] = [
  ...protocolCrates,
  ...transports,
  'traq-markdown-wire'
]
restrictions['traq-markdown-features'] = isolatedCapabilities
restrictions['markdown-standard-runtime'] = [
  ...without(
    isolatedCapabilities,
    'markdown-parser',
    grammarCrate,
    outputCrate
  ),
  ...protocolCrates
]
restrictions['markdown-commonmark-features'] = without(
  isolatedCapabilities,
  'markdown-parser',
  grammarCrate
)
restrictions['markdown-standard-features'] =
  restrictions['markdown-commonmark-features']

restrictions['traq-markdown-grammar'] = without(
  isolatedCapabilities,
  'traq-markdown-grammar',
  'markdown-parser',
  grammarCrate
)

restrictions['traq-markdown-processing'] = without(
  isolatedCapabilities,
  'traq-markdown-processing',
  'markdown-renderer',
  'markdown-extractor'
)

restrictions['traq-markdown-nodes'] = without(
  isolatedCapabilities,
  'traq-markdown-nodes',
  'markdown-codec'
)
restrictions['traq-markdown-wire'] = [outputCrate, ...abis, ...transports]
restrictions['traq-markdown-wasm'] = [
  outputCrate,
  'traq-markdown-c-api',
  'markdown-runtime-abi-c'
]
restrictions['traq-markdown-c-api'] = [
  outputCrate,
  'traq-markdown-wasm',
  'markdown-runtime-abi-wasm'
]

const protocolRestrictions = without(
  isolatedCapabilities,
  'markdown-parser',
  'markdown-codec',
  grammarCrate
)

restrictions['markdown-runtime'] = [...protocolRestrictions, ...abis]
restrictions['markdown-runtime-frame'] = [
  ...isolatedCapabilities,
  ...without(protocolCrates, 'markdown-runtime-frame')
]
restrictions['markdown-runtime-wire'] = [
  ...protocolRestrictions,
  grammarCrate,
  ...abis
]

for (const name of abis) {
  restrictions[name] = [
    ...protocolRestrictions,
    ...(name === 'markdown-runtime-abi-c' ? [grammarCrate] : []),
    ...without(abis, name)
  ]
}

export const crateRestrictions: Readonly<Record<string, readonly string[]>> =
  Object.freeze(restrictions)

// Build scripts run on the host and have a separate dependency graph.
export const buildDependencies: Readonly<Record<string, readonly string[]>> = {
  'traq-markdown-wire': ['traq-markdown-nodes', 'serde_json']
}

export const contractExporters = new Set([
  'markdown-runtime-abi-wasm',
  'traq-markdown-nodes',
  'traq-markdown-wasm'
])
