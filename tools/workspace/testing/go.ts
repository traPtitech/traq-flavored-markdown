import path from 'node:path'

import { goModules } from '../go-workspace.ts'
import { runProcess } from '../infrastructure/process.ts'
import { repositoryRoot } from '../paths.ts'

for (const module of goModules) {
  await runProcess(
    'go',
    ['test', '-count=1', './...'],
    path.join(repositoryRoot, module.directory),
    { timeoutMs: null }
  )
}
