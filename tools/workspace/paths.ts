import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  type NpmOwner,
  type WorkspaceOwner,
  owners,
  workspaceOwners
} from './descriptor.ts'

export const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url))

export const packagePath = (owner: WorkspaceOwner, ...parts: string[]) =>
  path.join(owners[owner].directory, ...parts)

export const packageRoot = (owner: WorkspaceOwner) =>
  path.join(repositoryRoot, packagePath(owner))

export function packageOwner(directory: string): WorkspaceOwner | undefined {
  for (const name of workspaceOwners) {
    const relative = path.relative(packageRoot(name), directory)
    if (
      relative === '' ||
      (relative !== '..' &&
        !relative.startsWith('..' + path.sep) &&
        !path.isAbsolute(relative))
    ) {
      return name
    }
  }
}

export const sdkRoot = packageRoot('sdk')
export const runtimeTraqRoot = packageRoot('runtime-traq')
export const traqExamplesRoot = path.join(repositoryRoot, 'examples', 'traq')
export const corpusRoot = path.join(repositoryRoot, 'tools', 'corpus')

export const cargoTargetDirectory = () =>
  path.resolve(repositoryRoot, Bun.env.CARGO_TARGET_DIR ?? 'target')

export const kotlinSource = (owner: NpmOwner, file: string) =>
  packagePath(owner, 'kotlin/src/commonMain/kotlin/jp/traq/markdown', file)
