import path from 'node:path'

import { expect, test } from 'bun:test'

import { validateGoOwnership } from './checks/go-boundaries.ts'
import { readGoWorkspace } from './go-workspace.ts'
import { withTempDirectory } from './infrastructure/temp-directory.ts'

const repository = 'github.com/traPtitech/traq-flavored-markdown'
const modulePath = (directory: string) => `${repository}/${directory}`

test('Go ownership follows the declared workspace modules', async () => {
  const go = await readGoWorkspace()
  expect(go.map(module => module.directory)).toEqual([
    '.',
    'examples/traq/go',
    'tests/integration/go'
  ])
  await validateGoOwnership()
})

test('Go package ownership follows imports inside the shared module', async () => {
  await withTempDirectory('go-package-graph-', async root => {
    await Bun.write(
      path.join(root, 'go.mod'),
      `module ${repository}\n\ngo 1.26.0\n`
    )
    const source = (pkg: string, dependency?: string) =>
      Bun.write(
        path.join(root, pkg, 'example.go'),
        `package example\n${dependency ? `import _ "${modulePath(dependency)}"\n` : ''}`
      )

    const core = 'packages/core/go/ast'
    const sdk = 'packages/sdk/go'
    const plugin = 'packages/plugins/commonmark/go'
    await source('.', sdk)
    await source(core)
    await source(sdk, core)
    await source(plugin, core)
    await validateGoOwnership(root)

    await source(sdk, plugin)
    await expect(validateGoOwnership(root)).rejects.toThrow(
      'disallowed owner dependency'
    )

    await source(sdk)
    await source(core, sdk)
    await expect(validateGoOwnership(root)).rejects.toThrow(
      'disallowed owner dependency'
    )
  })
})
