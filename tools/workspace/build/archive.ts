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

// The assembly tests compare the runtime exports with the SDK's parser contract.
const contracts = ['target/node-contracts', 'target/parser-contract']

await $`tar -czf ${path.resolve(archive)} ${distributions} tools/corpus/dist ${contracts}`.cwd(
  repositoryRoot
)
