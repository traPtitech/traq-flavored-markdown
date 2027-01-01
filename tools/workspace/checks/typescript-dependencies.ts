import { isBuiltin } from 'node:module'
import path from 'node:path'

import { dependencyOrder } from '../dependency-graph.ts'
import type { NpmOwner } from '../descriptor.ts'
import type { NpmManifest } from '../package-graph.ts'
import { isWithin } from '../paths.ts'

/** Resolve local sources from the same scan used for ownership checks. */
export function checkModuleCycles(
  owner: string,
  modules: ReadonlyMap<string, readonly string[]>
) {
  const dependencies = new Map<string, Set<string>>()

  for (const [file, specifiers] of modules) {
    const imports = new Set<string>()

    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) continue

      const target = path.posix.join(
        path.posix.dirname(file),
        withoutQuery(specifier)
      )
      const base = target.replace(/\.jsx?$/, '')
      const candidates = target.endsWith('.jsx')
        ? [base + '.tsx']
        : [
            target,
            base + '.ts',
            base + '.tsx',
            target + '/index.ts',
            target + '/index.tsx'
          ]
      const resolved = candidates.find(candidate => modules.has(candidate))

      if (resolved) imports.add(owner + '/' + resolved)
    }

    dependencies.set(owner + '/' + file, imports)
  }

  dependencyOrder(dependencies, 'module dependency')
}

export type WorkspaceExports = ReadonlyMap<string, readonly string[]>

type ImportSite = {
  root: string
  file: string
  specifier: string
  manifest: NpmManifest
  workspaceExports: WorkspaceExports
}

const withoutQuery = (specifier: string) => specifier.split('?')[0]!

function isHostDependency(specifier: string) {
  return (
    isBuiltin(specifier) ||
    specifier.startsWith('node:') ||
    specifier === 'bun' ||
    specifier.startsWith('bun:')
  )
}

function validatePackageEntry(
  site: ImportSite,
  specifier: string,
  mode: 'public' | 'development'
) {
  const { file, manifest, workspaceExports } = site
  const name = dependencyName(specifier)

  const declarations = [manifest.dependencies, manifest.peerDependencies]
  if (mode === 'development') declarations.push(manifest.devDependencies)

  if (
    name !== manifest.name &&
    !declarations.some(section => section && Object.hasOwn(section, name))
  ) {
    throw new Error(`${file}: undeclared ${mode} dependency ${name}`)
  }

  const entries = workspaceExports.get(name)
  const subpath = '.' + specifier.slice(name.length)

  if (
    entries &&
    !entries.some(entry =>
      entry.includes('*')
        ? new Bun.Glob(entry).match(subpath)
        : entry === subpath
    )
  ) {
    throw new Error(file + ': private package entry ' + specifier)
  }

  return name
}

export function validateTypescriptDependency(
  site: ImportSite & { owner: NpmOwner }
) {
  const { owner, root, file } = site
  const specifier = withoutQuery(site.specifier)

  const fail = (message: string): never => {
    throw new Error(file + ': ' + message)
  }

  if (specifier.startsWith('/@/') || specifier.startsWith('@/')) {
    fail('application alias ' + specifier)
  }

  if (specifier.startsWith('.')) {
    if (!isWithin(root, path.resolve(path.dirname(file), specifier))) {
      fail('import escapes package ownership')
    }

    return
  }

  if (isHostDependency(specifier)) {
    if (
      owner === 'runtime-traq' &&
      file === path.join(root, 'typescript', 'src', 'node.ts') &&
      site.specifier === 'node:fs/promises'
    ) {
      return
    }

    fail('host runtime dependency in a public package: ' + specifier)
  }

  const name = validatePackageEntry(site, specifier, 'public')

  if (
    owner !== 'editor-vue' &&
    (name === 'vue' || name.startsWith('@vue/') || name.startsWith('@vueuse/'))
  ) {
    fail('UI dependency in a portable package')
  }

  if (
    (name.startsWith('@tiptap/') || name.startsWith('prosemirror-')) &&
    owner !== 'editor-engine'
  ) {
    fail('Editor implementation dependency outside the editor engine')
  }
}

const dependencyName = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

export function validateDevelopmentDependency(
  site: ImportSite & {
    sharedHelpers?: string | undefined
    fixturesRoot: string
  }
) {
  const { root, file, specifier, sharedHelpers, fixturesRoot } = site
  const clean = withoutQuery(specifier)

  if (clean.startsWith('.')) {
    const resolved = path.resolve(path.dirname(file), clean)
    const sharedFixture =
      path.extname(resolved) === '.json' && isWithin(fixturesRoot, resolved)
    const sharedHelper = sharedHelpers && isWithin(sharedHelpers, resolved)
    const localRoot =
      sharedHelpers && isWithin(sharedHelpers, file) ? sharedHelpers : root

    if (!isWithin(localRoot, resolved) && !sharedFixture && !sharedHelper) {
      throw new Error(file + ': import escapes package ownership: ' + specifier)
    }

    return
  }

  if (isHostDependency(clean)) return

  validatePackageEntry(site, clean, 'development')
}
