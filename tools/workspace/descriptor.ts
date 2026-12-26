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
  'profile-traq': {
    directory: 'packages/profiles/traq',
    allows: [
      'core',
      'syntax-support',
      'plugin-commonmark',
      'plugin-extensions',
      'plugin-traq',
      'profile-commonmark',
      'sdk',
      'editor-core'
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
      'protocol',
      'profile-commonmark',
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
    allows: ['core', 'sdk']
  },
  'editor-engine': {
    directory: 'packages/editor/engine',
    allows: ['editor-core']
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
const assemblies = [
  'traq-markdown-grammar',
  'traq-markdown-processing',
  'traq-markdown-wire',
  ...transports
] as const

export const grammarCrate = 'markdown-grammar'
const isolatedCapabilities = [...engines, grammarCrate, ...assemblies]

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

restrictions['traq-markdown'] = [...abis, ...transports, 'traq-markdown-wire']
restrictions['traq-markdown-features'] = isolatedCapabilities
restrictions['markdown-profile-recipes'] = isolatedCapabilities
restrictions['markdown-standard-runtime'] = [
  ...without(engines, 'markdown-parser', 'markdown-codec'),
  ...abis,
  ...assemblies
]
restrictions['markdown-commonmark-features'] = [
  ...without(engines, 'markdown-parser'),
  ...assemblies
]

restrictions['traq-markdown-grammar'] = [
  'markdown-codec',
  'markdown-renderer',
  'markdown-extractor',
  ...without(assemblies, 'traq-markdown-grammar')
]

restrictions['traq-markdown-processing'] = [
  'markdown-parser',
  grammarCrate,
  'markdown-codec',
  ...without(assemblies, 'traq-markdown-processing')
]

restrictions['traq-markdown-wire'] = [...abis, ...transports]
restrictions['traq-markdown-wasm'] = [
  'traq-markdown-c-api',
  'markdown-runtime-abi-c'
]
restrictions['traq-markdown-c-api'] = [
  'traq-markdown-wasm',
  'markdown-runtime-abi-wasm'
]
restrictions['markdown-runtime'] = [
  ...without(engines, 'markdown-parser', 'markdown-codec'),
  ...abis,
  ...assemblies
]
restrictions[grammarCrate] = [
  ...without(engines, 'markdown-parser'),
  ...abis,
  ...assemblies
]
restrictions['markdown-runtime-frame'] = [
  ...isolatedCapabilities,
  ...abis,
  'markdown-runtime',
  'markdown-runtime-wire'
]
restrictions['markdown-runtime-wire'] = [
  ...without(isolatedCapabilities, 'markdown-parser', 'markdown-codec'),
  ...abis
]

for (const name of abis) {
  restrictions[name] = [
    ...without(engines, 'markdown-parser', 'markdown-codec'),
    ...(name === 'markdown-runtime-abi-c' ? [grammarCrate] : []),
    ...without(abis, name),
    ...assemblies
  ]
}

export const crateRestrictions: Readonly<Record<string, readonly string[]>> =
  Object.freeze(restrictions)
