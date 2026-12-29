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
