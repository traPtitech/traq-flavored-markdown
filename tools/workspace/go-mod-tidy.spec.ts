import path from 'node:path'

import { expect, test } from 'bun:test'

import { checkGoModTidy } from './checks/go-mod-tidy.ts'
import { withTempDirectory } from './infrastructure/temp-directory.ts'
import { privateGoModules, publishedGoModule } from './package-graph.ts'

test('Go module check identifies stale indirect requirements before publication', async () => {
  await withTempDirectory('markdown tidy fixture-', async root => {
    const version = '0.99.0'
    const repository = publishedGoModule.path
    await Bun.write(
      path.join(root, 'package.json'),
      JSON.stringify({ name: 'markdown', version })
    )
    await Bun.write(
      path.join(root, 'go.mod'),
      `module ${repository}\n\ngo 1.26.0\n`
    )
    await Bun.write(path.join(root, 'tfm.go'), 'package tfm\n')

    const [first] = privateGoModules
    for (const module of privateGoModules) {
      const dir = path.join(root, module.directory)
      const require = `require ${repository} v${version}`
      const indirect = module === first ? ' // indirect' : ''
      await Bun.write(
        path.join(dir, 'go.mod'),
        `module ${module.path}\n\ngo 1.26.0\n\n${require}${indirect}\n`
      )
      await Bun.write(
        path.join(dir, 'fixture.go'),
        `package fixture\n\nimport _ "${repository}"\n`
      )
    }

    const manifest = Bun.file(path.join(root, first.directory, 'go.mod'))
    const original = await manifest.text()
    const expected = original.replace(' // indirect', '')
    await expect(checkGoModTidy(root)).rejects.toThrow(
      `${first.directory}/go.mod needs go mod tidy. Expected:\n${expected}`
    )
    expect(await manifest.text()).toBe(original)
    await Bun.write(manifest, expected)
    await checkGoModTidy(root)
  })
}, 30000)
