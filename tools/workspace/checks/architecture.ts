import { readNpmPackageGraph } from '../package-graph.ts'
import { validateGoOwnership } from './go-boundaries.ts'
import { checkRustBoundaries } from './rust-boundaries.ts'
import { checkTypescriptBoundaries } from './typescript-boundaries.ts'

const workspace = await readNpmPackageGraph()
await checkRustBoundaries()
await validateGoOwnership()
await checkTypescriptBoundaries(workspace)

console.log(
  'Dependency direction: Rust crates, Go packages and TypeScript packages follow ownership boundaries'
)
