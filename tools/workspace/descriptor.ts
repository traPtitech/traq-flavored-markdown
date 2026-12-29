/** Owner IDs are stable within the workspace. npm names identify published packages. */
export const owners = {
  core: { npm: 'core', directory: 'packages/core', allows: [] },
  protocol: { directory: 'packages/protocol', allows: ['core'] },
  'syntax-support': { directory: 'packages/syntax-support', allows: ['core'] },
  'plugin-commonmark': {
    npm: 'plugin-commonmark',
    directory: 'packages/plugins/commonmark',
    allows: ['core', 'syntax-support']
  },
  'plugin-extensions': {
    npm: 'plugin-extensions',
    directory: 'packages/plugins/extensions',
    allows: ['core', 'syntax-support', 'plugin-commonmark']
  },
  'plugin-traq': {
    npm: 'plugin-traq',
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
  sdk: {
    npm: 'sdk',
    directory: 'packages/sdk',
    allows: ['core', 'protocol']
  },
  'editor-core': {
    npm: 'editor-core',
    directory: 'packages/editor/core',
    allows: ['core']
  },
  'profile-traq': {
    npm: 'profile-traq',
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
    npm: 'traq',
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
  'editor-engine': {
    npm: 'editor',
    directory: 'packages/editor/engine',
    allows: ['editor-core']
  },
  'editor-traq': {
    npm: 'editor-traq',
    directory: 'packages/editor/traq',
    allows: ['core', 'editor-core', 'profile-traq']
  },
  'editor-vue': {
    npm: 'editor-vue',
    directory: 'packages/editor/vue',
    allows: ['editor-core', 'editor-engine']
  }
} as const

export type WorkspaceOwner = keyof typeof owners
export const workspaceOwners = Object.keys(owners) as WorkspaceOwner[]

export type NpmOwner = {
  [Owner in WorkspaceOwner]: (typeof owners)[Owner] extends { npm: string }
    ? Owner
    : never
}[WorkspaceOwner]

export const isNpmOwner = (owner: unknown): owner is NpmOwner =>
  typeof owner === 'string' &&
  Object.hasOwn(owners, owner) &&
  'npm' in owners[owner as WorkspaceOwner]

export const npmOwners = workspaceOwners.filter(isNpmOwner)

export const npmPackageName = (owner: NpmOwner) =>
  '@traq-flavored-markdown/' + owners[owner].npm

export function allowsOwner(
  source: WorkspaceOwner,
  destination: WorkspaceOwner
) {
  return (
    source === destination ||
    owners[source].allows.some(owner => owner === destination)
  )
}
