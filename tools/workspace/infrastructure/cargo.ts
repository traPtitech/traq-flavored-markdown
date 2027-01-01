import { $ } from 'bun'

import { cargoTargetDirectory, repositoryRoot } from '../paths.ts'

export function cargo(
  action: 'run' | 'build',
  args: string[],
  env: Record<string, string> = {}
) {
  return $`cargo ${action} --locked ${args}`.cwd(repositoryRoot).env({
    ...Bun.env,
    ...env,
    CARGO_TARGET_DIR: cargoTargetDirectory()
  })
}
