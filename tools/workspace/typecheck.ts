import { runScript } from './infrastructure/scripts.ts'
import { readNpmPackageGraph } from './package-graph.ts'
import {
  corpusRoot,
  packageRoot,
  repositoryRoot,
  traqExamplesRoot
} from './paths.ts'

for (const project of [
  'tsconfig.json',
  'tests/browser/tsconfig.json',
  'tests/integration/typescript/tsconfig.json'
]) {
  await runScript(repositoryRoot, 'tools/workspace/tsc.ts', '-p', project)
}

const { graph } = await readNpmPackageGraph()

for (const name of graph.order) {
  await runScript(packageRoot(name), 'typecheck')
}

await runScript(traqExamplesRoot, 'typecheck')
await runScript(corpusRoot, 'typecheck')
