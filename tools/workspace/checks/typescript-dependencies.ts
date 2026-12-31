import { isBuiltin } from 'node:module'
import path from 'node:path'

import { dependencyOrder } from '../dependency-graph.ts'
import { type NpmOwner, allowsOwner } from '../descriptor.ts'
import type { NpmManifest } from '../package-graph.ts'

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

      const target = path.posix.join(path.posix.dirname(file), specifier)
      const source = target.replace(/\.js$/, '.ts')
      const resolved = [source, source + '.ts', source + '/index.ts'].find(
        candidate => modules.has(candidate)
      )

      if (resolved) imports.add(owner + '/' + resolved)
    }

    dependencies.set(owner + '/' + file, imports)
  }

  dependencyOrder(dependencies, 'module dependency')
}

export function validateTypescriptDependency(options: {
  owner: NpmOwner
  root: string
  file: string
  specifier: string
  manifest: NpmManifest
  owners: ReadonlyMap<string, NpmOwner>
}): void {
  const { owner, root, file, specifier, manifest, owners } = options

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

  if (
    specifier.startsWith('node:') ||
    specifier === 'bun' ||
    specifier.startsWith('bun:')
  ) {
    if (
      owner === 'runtime-traq' &&
      file === path.join(root, 'typescript', 'src', 'node.ts') &&
      specifier === 'node:fs/promises'
    ) {
      return
    }

    fail('host runtime dependency in a public package: ' + specifier)
  }

  const name = dependencyName(specifier)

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

  const dependency = owners.get(name)

  if (
    name.startsWith('@traq-flavored-markdown/') &&
    (!dependency || !allowsOwner(owner, dependency))
  ) {
    fail('upward dependency ' + name)
  }

  if (
    name !== manifest.name &&
    !Object.hasOwn(manifest.dependencies ?? {}, name) &&
    !Object.hasOwn(manifest.peerDependencies ?? {}, name)
  ) {
    fail('undeclared public dependency ' + name)
  }
}

const dependencyName = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

export function isWithin(root: string, file: string) {
  const relative = path.relative(root, file)

  return (
    relative !== '..' &&
    !relative.startsWith('..' + path.sep) &&
    !path.isAbsolute(relative)
  )
}

export function validateDevelopmentDependency({
  root,
  file,
  specifier,
  manifest,
  workspaceExports,
  sharedHelpers,
  fixturesRoot
}: {
  root: string
  file: string
  specifier: string
  manifest: NpmManifest
  workspaceExports: ReadonlyMap<string, readonly string[]>
  sharedHelpers?: string | undefined
  fixturesRoot: string
}): void {
  const clean = specifier.split('?')[0]!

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

  if (isBuiltin(clean) || clean === 'bun' || clean.startsWith('bun:')) return

  const name = dependencyName(clean)
  if (
    name !== manifest.name &&
    !Object.hasOwn(manifest.dependencies ?? {}, name) &&
    !Object.hasOwn(manifest.peerDependencies ?? {}, name) &&
    !Object.hasOwn(manifest.devDependencies ?? {}, name)
  ) {
    throw new Error(file + ': undeclared development dependency ' + name)
  }

  const entries = workspaceExports.get(name)
  const subpath = '.' + clean.slice(name.length)
  if (
    entries &&
    !entries.some(entry =>
      entry.includes('*')
        ? new Bun.Glob(entry).match(subpath)
        : entry === subpath
    )
  ) {
    throw new Error(file + ': private package entry ' + clean)
  }
}
