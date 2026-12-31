import { owners, pluginOwners } from './descriptor.ts'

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
  'markdown-grammar-adapter',
  'markdown-runtime-frame',
  'markdown-runtime-wire',
  ...abis
] as const
const assemblies = [
  'traq-markdown-grammar',
  'traq-markdown-nodes',
  'traq-markdown-processing',
  'traq-markdown-processing-service',
  ...transports
] as const

const grammarCrate = 'markdown-grammar'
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

for (const owner of pluginOwners) {
  const plugin = owners[owner].nodeGroup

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
  'traq-markdown-processing-service'
]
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
restrictions['traq-markdown-processing-service'] = [
  outputCrate,
  ...abis,
  ...transports
]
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

restrictions['markdown-grammar-adapter'] = [...protocolRestrictions, ...abis]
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
  'traq-markdown-wasm': ['serde', 'serde_json'],
  'traq-markdown-processing-service': ['traq-markdown-nodes', 'serde_json']
}

export const contractExporters = new Set([
  'markdown-runtime-abi-wasm',
  'traq-markdown-nodes',
  'traq-markdown-wasm',
  'traq-markdown-processing-service'
])
