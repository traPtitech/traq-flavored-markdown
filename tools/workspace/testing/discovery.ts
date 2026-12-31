import path from 'node:path'

import { repositoryRoot } from '../paths.ts'
import { type TestGroup, testGroups } from './suites.ts'

type Patterns = {
  include: readonly string[]
  exclude?: readonly string[]
}

export function createClassifier<Name extends string>(
  groups: Readonly<Record<Name, Patterns>>
) {
  const compile = (patterns: readonly string[]) =>
    patterns.map(pattern => new Bun.Glob(pattern))
  const rules = (Object.keys(groups) as Name[]).map(name => ({
    name,
    include: compile(groups[name].include),
    exclude: compile(groups[name].exclude ?? [])
  }))

  return (file: string): Name => {
    const normalized = file.replaceAll('\\', '/')
    const matches = (glob: Bun.Glob) => glob.match(normalized)
    const selected = rules.filter(
      rule => rule.include.some(matches) && !rule.exclude.some(matches)
    )

    if (!selected.length) {
      throw new Error(`Test has no resource suite: ${normalized}`)
    }

    if (selected.length > 1) {
      const names = selected.map(rule => rule.name)
      throw new Error(
        `Test belongs to multiple resource suites: ${normalized}: ${names.join(', ')}`
      )
    }

    return selected[0].name
  }
}

export const suiteFor = createClassifier(testGroups)

export function discoverTests(root = repositoryRoot) {
  const pattern = new Bun.Glob(
    '{packages,tools,tests,examples}/**/*.{spec,test}.{ts,tsx}'
  )

  return [...pattern.scanSync({ cwd: root, onlyFiles: true })]
    .map(file => file.replaceAll('\\', '/'))
    .filter(
      file =>
        !file
          .split('/')
          .some(part => part === 'node_modules' || part === 'dist')
    )
    .sort()
}

// Validate the full inventory before starting even a single selected suite.
export function groupTests(files: readonly string[]) {
  const grouped = new Map<TestGroup, string[]>()

  for (const file of files) {
    const group = suiteFor(file)
    const tests = grouped.get(group) ?? []
    tests.push(file)
    grouped.set(group, tests)
  }

  return (group: TestGroup, cwd = repositoryRoot) => {
    const tests = grouped.get(group)
    if (!tests) throw new Error('Empty test suite: ' + group)

    return tests.map(file => {
      const relative = path.relative(cwd, path.join(repositoryRoot, file))
      return './' + relative.replaceAll('\\', '/')
    })
  }
}
