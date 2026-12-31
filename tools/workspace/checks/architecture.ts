import path from 'node:path'

import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { sdkRoot } from '../paths.ts'
import { validateGoOwnership } from './go-boundaries.ts'
import { checkRustBoundaries } from './rust-boundaries.ts'

await readNpmPackageGraph()
await checkRustBoundaries()
await validateGoOwnership()

const pkg = await readPackageManifest(path.join(sdkRoot, 'package.json'))
if (Object.keys(pkg.dependencies ?? {}).length !== 0) {
  throw new Error('Runtime dependencies are not allowed')
}

await import('./typescript-boundaries.ts')

console.log(
  'Dependency direction: Rust crates, Go packages and TypeScript packages follow ownership boundaries'
)
