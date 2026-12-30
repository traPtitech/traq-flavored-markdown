import path from 'node:path'

import { $ } from 'bun'

import { nodeContractsDirectory } from '../../../packages/runtimes/traq/scripts/node-contracts.ts'
import { parserContractDirectory } from '../../../packages/sdk/scripts/parser-contract.ts'
import { npmOwners } from '../descriptor.ts'
import { corpusRoot, packageRoot, repositoryRoot } from '../paths.ts'

const [archive, ...rest] = Bun.argv.slice(2)
if (!archive || rest.length) {
  throw new Error('usage: bun tools/workspace/build/archive.ts <archive-path>')
}

function archivePath(directory: string) {
  const relative = path.relative(repositoryRoot, directory)

  if (
    !relative ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Build output outside the repository: ' + directory)
  }

  return relative.replaceAll(path.sep, '/')
}

// Assembly tests consume the same contract exports as the binding generators.
const outputs = [
  ...npmOwners.map(name => path.join(packageRoot(name), 'dist')),
  path.join(corpusRoot, 'dist'),
  nodeContractsDirectory(),
  parserContractDirectory()
].map(archivePath)

await $`tar -czf ${path.resolve(archive)} ${outputs}`.cwd(repositoryRoot)
