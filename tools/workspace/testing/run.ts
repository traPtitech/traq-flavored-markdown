import { packageRoot, repositoryRoot } from '../paths.ts'
import { type SuiteName, discoverTests, suiteFor, suites } from './suites.ts'

const isSuite = (name: string): name is SuiteName => Object.hasOwn(suites, name)
const selected = Bun.argv.slice(2)
if (!selected.every(isSuite)) {
  throw new Error('Expected test suite: ' + Object.keys(suites).join(', '))
}

const files = discoverTests()
if (!files.length) throw new Error('No TypeScript tests discovered')

// Classify every discovered file, even when running only one suite. New tests
// cannot silently fall out of the selected resource graph.
const classified = files.map(file => ({ file, suite: suiteFor(file) }))

for (const suite of selected.length
  ? selected
  : Object.keys(suites).filter(isSuite)) {
  const definition = suites[suite]
  const tests = classified
    .filter(test => test.suite === suite)
    .map(({ file }) => './' + file)

  if (!tests.length) throw new Error(`Empty test suite: ${suite}`)

  console.log(`${suite}: ${definition.resources}`)

  const vitest = 'project' in definition
  const args = vitest
    ? ['run', 'test']
    : [
        'test',
        '--timeout',
        String(definition.timeout),
        '--max-concurrency',
        '1',
        ...tests
      ]

  const process = Bun.spawn([Bun.argv[0], ...args], {
    cwd: vitest ? packageRoot(definition.project) : repositoryRoot,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit'
  })
  if ((await process.exited) !== 0) {
    throw new Error(`${suite} test suite failed`)
  }
}
