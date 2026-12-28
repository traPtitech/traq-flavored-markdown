import path from 'node:path'

import { $ } from 'bun'

const compiler = path.join(
  path.dirname(
    Bun.fileURLToPath(import.meta.resolve('@typescript/native/package.json'))
  ),
  'bin/tsc'
)

export async function tsc(...args: string[]) {
  await $`node ${compiler} ${args}`
}

if (import.meta.main) await tsc(...Bun.argv.slice(2))
