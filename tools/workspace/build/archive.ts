import path from 'node:path'

import { $ } from 'bun'

import { packageNames, packageRoot, repositoryRoot } from '../paths.ts'

const [archive, ...rest] = Bun.argv.slice(2)
if (!archive || rest.length) {
  throw new Error('usage: bun tools/workspace/build/archive.ts <archive-path>')
}

const distributions = packageNames.map(name =>
  path
    .relative(repositoryRoot, path.join(packageRoot(name), 'dist'))
    .replaceAll(path.sep, '/')
)

await $`tar -czf ${path.resolve(archive)} ${distributions} tools/corpus/dist target/node-contracts/contracts.json`.cwd(
  repositoryRoot
)
