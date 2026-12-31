import path from 'node:path'

import { $ } from 'bun'

import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../../infrastructure/json.ts'
import { crateRestrictions } from '../crate-policy.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import type { WorkspaceModule } from '../module-graph.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { packageOwner, sdkRoot } from '../paths.ts'
import { validateGoOwnership } from './go-boundaries.ts'
import {
  cargoDependencies,
  validateCapabilities,
  validateCrateDependencies
} from './rust-dependencies.ts'

await readNpmPackageGraph()

const location = 'cargo metadata'
const output = (
  await $`cargo metadata --locked --no-deps --format-version 1`.quiet()
).text()
const metadata = jsonObject(parseJson(output, location), location)
const packages = jsonArray(metadata.packages, location + '.packages')

const modules: WorkspaceModule[] = []

for (const value of packages) {
  const crate = jsonObject(value, 'cargo package')
  const name = jsonString(crate.name, 'cargo package name')
  const manifest = jsonString(crate.manifest_path, name + '.manifest_path')
  const source = packageOwner(path.dirname(manifest))
  if (!source) continue

  if (!Object.hasOwn(crateRestrictions, name)) {
    throw new Error(name + ': missing capability policy')
  }

  modules.push({
    name,
    owner: source,
    dependencies: cargoDependencies(
      name,
      jsonArray(crate.dependencies, name + '.dependencies').map(value => {
        const dependency = jsonObject(value, name + ' dependency')
        const kind =
          dependency.kind === null
            ? null
            : jsonString(dependency.kind, name + ' dependency kind')
        return {
          name: jsonString(dependency.name, name + ' dependency name'),
          kind,
          optional: dependency.optional === true
        }
      })
    )
  })
}

validateCrateDependencies(modules)

// Resolve each root separately so other workspace members cannot enable its optional dependencies.
for (const name of Object.keys(crateRestrictions)) {
  const tree = (
    await $`cargo tree --locked --package ${name} --edges normal --prefix none --format {p}`.quiet()
  ).text()

  validateCapabilities(
    name,
    new Set(
      tree
        .trim()
        .split(/\r?\n/)
        .map(line => line.split(' ')[0])
    )
  )
}

await validateGoOwnership()

const pkg = await readPackageManifest(path.join(sdkRoot, 'package.json'))
if (Object.keys(pkg.dependencies ?? {}).length !== 0) {
  throw new Error('Runtime dependencies are not allowed')
}

await import('./typescript-boundaries.ts')

console.log(
  'Dependency direction: Rust crates, Go packages and TypeScript packages follow ownership boundaries'
)
