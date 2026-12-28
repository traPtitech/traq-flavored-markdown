import path from 'node:path'

import { $ } from 'bun'

import { crateRestrictions } from '../crate-policy.ts'
import {
  jsonArray,
  jsonObject,
  jsonString,
  parseJson
} from '../infrastructure/json.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import {
  packageOwner,
  readNpmPackageGraph,
  validateGoOwnership
} from '../package-graph.ts'
import { sdkRoot } from '../paths.ts'
import {
  type WorkspaceModule,
  capabilityChecks,
  cargoDependencies,
  validateCapabilities,
  validateModules
} from '../policy.ts'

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

validateModules(modules, false)

// Resolve each restricted root separately: workspace feature unification would
// otherwise combine optional syntax/text capabilities from unrelated consumers.
for (const { name, features } of capabilityChecks()) {
  const args = features.length
    ? ['--no-default-features', '--features', features.join(',')]
    : []

  const tree = (
    await $`cargo tree --locked --package ${name} ${args} --edges normal --prefix none --format {p}`.quiet()
  ).text()

  validateCapabilities(
    name,
    new Set(
      tree
        .trim()
        .split(/\r?\n/)
        .map(line => line.split(' ')[0])
    ),
    features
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
