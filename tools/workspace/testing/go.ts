import path from 'node:path'

import { goModules } from '../package-graph.ts'
import { repositoryRoot } from '../paths.ts'

for (const module of goModules) {
  const process = Bun.spawn(['go', 'test', '-count=1', './...'], {
    cwd: path.join(repositoryRoot, module.directory),
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit'
  })
  if ((await process.exited) !== 0) {
    throw new Error(`Go tests failed: ${module.directory}`)
  }
}
