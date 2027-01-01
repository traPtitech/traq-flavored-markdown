import path from 'node:path'

import { $ } from 'bun'

export const readManifest = async <T>(
  directory: string,
  parse: (value: unknown) => T
): Promise<T> =>
  parse(await Bun.file(path.join(directory, 'contracts.json')).json())

export const runCommand = (command: string[], cwd: string) =>
  $`${command[0]} ${command.slice(1)}`.cwd(cwd)
