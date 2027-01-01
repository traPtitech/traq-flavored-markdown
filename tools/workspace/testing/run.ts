import { runProcess } from '../infrastructure/process.ts'
import { packageRoot, repositoryRoot } from '../paths.ts'
import { discoverTests, groupTests } from './discovery.ts'
import { type SuiteName, suites } from './suites.ts'

const isSuite = (name: string): name is SuiteName => Object.hasOwn(suites, name)
const selected = Bun.argv.slice(2)
if (!selected.every(isSuite)) {
  throw new Error('Expected test suite: ' + Object.keys(suites).join(', '))
}

const filesFor = groupTests(discoverTests())
const requested = selected.length
  ? selected
  : Object.keys(suites).filter(isSuite)
const plan = requested.map(suite => {
  const definition = suites[suite]
  const cwd =
    'project' in definition ? packageRoot(definition.project) : repositoryRoot

  return { suite, definition, cwd, files: filesFor(suite, cwd) }
})

for (const { suite, definition, cwd, files } of plan) {
  console.log(`${suite}: ${definition.resources}`)

  const args =
    'project' in definition
      ? ['run', 'test', ...files]
      : [
          'test',
          '--timeout',
          String(definition.timeout),
          '--max-concurrency',
          '1',
          ...files
        ]

  await runProcess(Bun.argv[0], args, cwd, { timeoutMs: null })
}
