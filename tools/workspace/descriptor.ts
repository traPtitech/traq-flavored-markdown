/** Ownership is architectural policy; manifest order and publication peers are not. */
export const owners = {
  core: { directory: 'packages/core', allows: [] },
  'plugin-commonmark': {
    directory: 'packages/plugins/commonmark',
    allows: ['core']
  },
  'plugin-extensions': {
    directory: 'packages/plugins/extensions',
    allows: ['core', 'plugin-commonmark']
  },
  'plugin-traq': {
    directory: 'packages/plugins/traq',
    allows: ['core', 'plugin-commonmark', 'plugin-extensions']
  },
  sdk: {
    directory: 'packages/sdk',
    allows: ['core', 'plugin-commonmark', 'plugin-extensions', 'plugin-traq']
  },
  'vue-editor': {
    directory: 'packages/vue-editor',
    allows: [
      'core',
      'plugin-commonmark',
      'plugin-extensions',
      'plugin-traq',
      'sdk'
    ]
  }
} as const

export type PackageName = keyof typeof owners
export const isPackageName = (name: string): name is PackageName =>
  Object.hasOwn(owners, name)

export const packageNames = Object.keys(owners).filter(isPackageName)

export const nativePackageNames = packageNames.filter(
  name => name !== 'vue-editor'
)

export function allowsOwner(source: PackageName, destination: PackageName) {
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

const assemblies = [
  'traq-markdown-grammar',
  'traq-markdown-processing',
  'traq-markdown-wasm'
] as const

const without = (names: readonly string[], ...allowed: string[]) =>
  names.filter(name => !allowed.includes(name))

const restrictions: Record<string, readonly string[]> = {}

for (const name of [
  'markdown-ast',
  'markdown-definitions',
  'markdown-definitions-derive'
]) {
  restrictions[name] = [...engines, ...assemblies]
}

for (const name of engines) {
  restrictions[name] = [...without(engines, name), ...assemblies]
}

for (const plugin of ['commonmark', 'extensions', 'traq']) {
  restrictions['markdown-' + plugin + '-contracts'] = [
    ...engines,
    ...assemblies
  ]

  restrictions['markdown-' + plugin + '-text'] = [
    ...without(engines, 'markdown-renderer'),
    ...assemblies
  ]

  restrictions[
    plugin === 'commonmark'
      ? 'markdown-commonmark-syntax'
      : 'markdown-' + plugin + '-syntax'
  ] = [...without(engines, 'markdown-parser'), ...assemblies]
}

restrictions['markdown-traq-extraction'] = [
  ...without(engines, 'markdown-extractor'),
  ...assemblies
]

restrictions['traq-markdown-features'] = [...engines, ...assemblies]

restrictions['traq-markdown-grammar'] = [
  'markdown-codec',
  'markdown-renderer',
  'markdown-extractor',
  'traq-markdown-processing',
  'traq-markdown-wasm'
]

restrictions['traq-markdown-processing'] = [
  'markdown-parser',
  'markdown-codec',
  'traq-markdown-grammar',
  'traq-markdown-wasm'
]

restrictions['traq-markdown-wasm'] = []
restrictions['traq-markdown-example'] = []

export const crateRestrictions: Readonly<Record<string, readonly string[]>> =
  Object.freeze(restrictions)
