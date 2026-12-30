import { existsSync } from 'node:fs'
import path from 'node:path'

import { jsonObject } from '../../infrastructure/json.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { type NpmManifest, readNpmPackageGraph } from '../package-graph.ts'
import {
  corpusRoot,
  packageRoot,
  repositoryRoot,
  traqExamplesRoot
} from '../paths.ts'
import { importSpecifiers } from './import-specifiers.ts'
import {
  checkModuleCycles,
  isWithin,
  validateDevelopmentDependency,
  validateTypescriptDependency
} from './typescript-dependencies.ts'

const { manifests, graph } = await readNpmPackageGraph()

// Generators may use shared I/O, but workspace ownership belongs to the caller.
const contracts = path.join(repositoryRoot, 'tools/contracts')
const infrastructure = path.join(repositoryRoot, 'tools/infrastructure')

for (const root of [contracts, infrastructure]) {
  const pattern = root === contracts ? '{model,emitters,io}/**/*.ts' : '**/*.ts'

  for await (const relative of new Bun.Glob(pattern).scan({
    cwd: root,
    onlyFiles: true
  })) {
    const file = path.join(root, relative)

    for (const specifier of importSpecifiers(
      file,
      await Bun.file(file).text()
    )) {
      if (!specifier.startsWith('.')) continue

      const target = path.resolve(path.dirname(file), specifier)
      if (!isWithin(root, target) && !isWithin(infrastructure, target)) {
        throw new Error(file + ': upward tooling dependency ' + specifier)
      }
    }
  }
}

for (const owner of graph.order) {
  const manifest = manifests[owner]

  const directory = path.join(packageRoot(owner), 'typescript', 'src')
  const modules = new Map<string, string[]>()

  for await (const relative of new Bun.Glob('**/*.{ts,vue}').scan({
    cwd: directory,
    onlyFiles: true
  })) {
    const file = path.join(directory, relative)
    const source = await Bun.file(file).text()
    if (source.includes('@traptitech/traq-markdown-it')) {
      throw new Error(file + ': retired package dependency')
    }

    const specifiers = importSpecifiers(file, source)
    modules.set(relative.replaceAll('\\', '/'), specifiers)

    for (const specifier of specifiers) {
      validateTypescriptDependency({
        owner,
        root: packageRoot(owner),
        file,
        specifier,
        manifest,
        owners: graph.ownerByName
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

const testRoot = path.join(repositoryRoot, 'tests')
const fixturesRoot = path.join(testRoot, 'fixtures')
const workspaceExports = new Map(
  Object.values(manifests).map(manifest => [
    manifest.name,
    Object.keys(jsonObject(manifest.exports, manifest.name + '.exports'))
  ])
)

async function checkDevelopmentTree(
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

    for await (const relative of new Bun.Glob('**/*.{ts,tsx,vue}').scan({
      cwd,
      onlyFiles: true
    })) {
      if (
        relative
          .split(/[\\/]/)
          .some(part => part === 'node_modules' || part === 'dist')
      ) {
        continue
      }

      const file = path.join(cwd, relative)
      for (const specifier of importSpecifiers(
        file,
        await Bun.file(file).text()
      )) {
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

for (const owner of graph.order) {
  await checkDevelopmentTree(packageRoot(owner), manifests[owner], [
    'typescript/tests',
    'examples',
    'browser-tests'
  ])
}

await checkDevelopmentTree(
  testRoot,
  await readPackageManifest(path.join(repositoryRoot, 'package.json')),
  ['browser', 'integration/typescript', 'package-consumer', 'support']
)
await checkDevelopmentTree(
  traqExamplesRoot,
  await readPackageManifest(path.join(traqExamplesRoot, 'package.json')),
  ['typescript']
)
await checkDevelopmentTree(
  path.dirname(corpusRoot),
  await readPackageManifest(path.join(corpusRoot, 'package.json')),
  [path.basename(corpusRoot)]
)

console.log(
  'TypeScript tests and examples follow direct dependencies and package exports'
)
