import { $ } from 'bun'

import { readNpmPackageGraph } from './package-graph.ts'
import {
  corpusRoot,
  packageRoot,
  repositoryRoot,
  traqExamplesRoot
} from './paths.ts'

await $.cwd(
  repositoryRoot
)`${Bun.argv[0]} run tools/workspace/tsc.ts -p tsconfig.json`

await $.cwd(
  repositoryRoot
)`${Bun.argv[0]} run tools/workspace/tsc.ts -p tests/browser/tsconfig.json`

await $.cwd(
  repositoryRoot
)`${Bun.argv[0]} run tools/workspace/tsc.ts -p tests/integration/typescript/tsconfig.json`

const { graph } = await readNpmPackageGraph()

for (const name of graph.order) {
  // Vue checks its single-file components with vue-tsc.
  if (name !== 'editor-vue') {
    await $.cwd(
      repositoryRoot
    )`${Bun.argv[0]} run tools/workspace/tsc.ts -p ${packageRoot(name)}/typescript/tsconfig.build.json --noEmit`
  }

  await $.cwd(packageRoot(name))`${Bun.argv[0]} run typecheck`
}

await $.cwd(traqExamplesRoot)`${Bun.argv[0]} run typecheck`
await $.cwd(corpusRoot)`${Bun.argv[0]} run typecheck`
