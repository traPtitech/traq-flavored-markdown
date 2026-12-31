function plugin<Group extends string>(group: Group, ...dependencies: string[]) {
  return {
    npm: `plugin-${group}`,
    directory: `packages/plugins/${group}`,
    nodeGroup: group,
    allows: ['core', 'syntax-support', ...dependencies]
  } as const
}

/** Owner IDs are stable within the workspace. npm names identify published packages. */
export const owners = {
  core: { npm: 'core', directory: 'packages/core', allows: [] },
  protocol: { directory: 'packages/protocol', allows: ['core'] },
  'syntax-support': { directory: 'packages/syntax-support', allows: ['core'] },
  'plugin-commonmark': plugin('commonmark'),
  'plugin-extensions': plugin('extensions', 'plugin-commonmark'),
  'plugin-traq': plugin('traq', 'plugin-commonmark'),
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

type OwnersWith<Key extends string> = {
  [Owner in WorkspaceOwner]: Key extends keyof (typeof owners)[Owner]
    ? Owner
    : never
}[WorkspaceOwner]

export type NpmOwner = OwnersWith<'npm'>
export type PluginOwner = OwnersWith<'nodeGroup'>

export const isNpmOwner = (owner: unknown): owner is NpmOwner =>
  typeof owner === 'string' &&
  Object.hasOwn(owners, owner) &&
  'npm' in owners[owner as WorkspaceOwner]

export const npmOwners = workspaceOwners.filter(isNpmOwner)

export const pluginOwners = npmOwners.filter(
  (owner): owner is PluginOwner => 'nodeGroup' in owners[owner]
)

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
