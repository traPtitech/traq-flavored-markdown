import { existsSync } from 'node:fs'
import path from 'node:path'

import { jsonObject } from '../../infrastructure/json.ts'
import type { NpmOwner } from '../descriptor.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import type { NpmManifest, NpmWorkspace } from '../package-graph.ts'
import {
  corpusRoot,
  isWithin,
  packageRoot,
  repositoryRoot,
  traqExamplesRoot
} from '../paths.ts'
import { importSpecifiers } from './import-specifiers.ts'
import {
  type WorkspaceExports,
  checkModuleCycles,
  validateDevelopmentDependency,
  validateTypescriptDependency
} from './typescript-dependencies.ts'

const testRoot = path.join(repositoryRoot, 'tests')
const fixturesRoot = path.join(testRoot, 'fixtures')

async function* scanModules(cwd: string, pattern = '**/*.{ts,tsx,vue}') {
  for await (const relative of new Bun.Glob(pattern).scan({
    cwd,
    onlyFiles: true
  })) {
    const name = relative.replaceAll('\\', '/')
    if (
      name.split('/').some(part => part === 'node_modules' || part === 'dist')
    ) {
      continue
    }

    const file = path.join(cwd, relative)
    const source = await Bun.file(file).text()

    yield { name, file, source, specifiers: importSpecifiers(file, source) }
  }
}

async function checkTooling() {
  // Generators may use shared I/O, but workspace ownership belongs to the caller.
  const contracts = path.join(repositoryRoot, 'tools/contracts')
  const infrastructure = path.join(repositoryRoot, 'tools/infrastructure')

  for (const root of [contracts, infrastructure]) {
    const pattern =
      root === contracts ? '{model,emitters,io}/**/*.ts' : '**/*.ts'

    for await (const { file, specifiers } of scanModules(root, pattern)) {
      for (const specifier of specifiers) {
        if (!specifier.startsWith('.')) continue

        const target = path.resolve(path.dirname(file), specifier)
        if (!isWithin(root, target) && !isWithin(infrastructure, target)) {
          throw new Error(file + ': upward tooling dependency ' + specifier)
        }
      }
    }
  }
}

async function checkPublicSources(
  owner: NpmOwner,
  manifest: NpmManifest,
  workspaceExports: WorkspaceExports
) {
  const root = packageRoot(owner)
  const directory = path.join(root, 'typescript', 'src')
  const modules = new Map<string, string[]>()

  for await (const { name, file, source, specifiers } of scanModules(
    directory
  )) {
    if (source.includes('@traptitech/traq-markdown-it')) {
      throw new Error(file + ': retired package dependency')
    }

    modules.set(name, specifiers)

    for (const specifier of specifiers) {
      validateTypescriptDependency({
        owner,
        root,
        file,
        specifier,
        manifest,
        workspaceExports
      })
    }

    if (owner !== 'core' && /interface (?:Node|Document)\s*[<{]/.test(source)) {
      throw new Error(file + ': redeclared AST')
    }
  }

  checkModuleCycles(owner, modules)

  console.log(
    owner + ': ' + modules.size + ' modules follow ownership and cycle checks'
  )
}

async function checkDevelopmentTree(
  workspaceExports: WorkspaceExports,
  root: string,
  manifest: NpmManifest,
  directories: readonly string[]
) {
  for (const directory of directories) {
    const cwd = path.join(root, directory)
    if (!existsSync(cwd)) continue

    const sharedHelpers =
      directory === 'typescript/tests' &&
      (root === packageRoot('editor-vue') ||
        root === packageRoot('editor-engine'))
        ? path.join(packageRoot('editor-engine'), 'typescript/tests/helpers')
        : undefined

    for await (const { file, specifiers } of scanModules(cwd)) {
      for (const specifier of specifiers) {
        validateDevelopmentDependency({
          root,
          file,
          specifier,
          manifest,
          workspaceExports,
          sharedHelpers,
          fixturesRoot
        })
      }
    }
  }
}

export async function checkTypescriptBoundaries({
  manifests,
  graph
}: NpmWorkspace) {
  await checkTooling()

  const workspaceExports = new Map(
    Object.values(manifests).map(manifest => [
      manifest.name,
      Object.keys(jsonObject(manifest.exports, manifest.name + '.exports'))
    ])
  )

  for (const owner of graph.order) {
    await checkPublicSources(owner, manifests[owner], workspaceExports)
    await checkDevelopmentTree(
      workspaceExports,
      packageRoot(owner),
      manifests[owner],
      ['typescript/tests', 'examples', 'browser-tests']
    )
  }

  await checkDevelopmentTree(
    workspaceExports,
    testRoot,
    await readPackageManifest(path.join(repositoryRoot, 'package.json')),
    ['browser', 'integration/typescript', 'package-consumer', 'support']
  )

  await checkDevelopmentTree(
    workspaceExports,
    traqExamplesRoot,
    await readPackageManifest(path.join(traqExamplesRoot, 'package.json')),
    ['typescript']
  )

  await checkDevelopmentTree(
    workspaceExports,
    path.dirname(corpusRoot),
    await readPackageManifest(path.join(corpusRoot, 'package.json')),
    [path.basename(corpusRoot)]
  )

  console.log(
    'TypeScript packages, tests and examples follow direct dependencies and package exports'
  )
}
