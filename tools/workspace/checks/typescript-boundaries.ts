import path from 'node:path'

import { readNpmPackageGraph } from '../package-graph.ts'
import { packageRoot } from '../paths.ts'
import { importSpecifiers } from './import-specifiers.ts'
import { validateTypescriptDependency } from './typescript-dependencies.ts'

const { manifests, graph } = await readNpmPackageGraph()

const byName = new Map(
  graph.order.map(name => [manifests[name].name, name] as const)
)

for (const owner of graph.order) {
  const manifest = manifests[owner]

  if (owner === 'sdk' || owner === 'vue-editor') {
    const dependencies = Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies
    })

    if (
      dependencies.some(dependency =>
        /^(?:plugin-|profile-)/.test(byName.get(dependency) ?? '')
      )
    ) {
      throw new Error(owner + ': applications supply the Markdown plugins')
    }
  }

  const directory = path.join(packageRoot(owner), 'typescript', 'src')
  let count = 0

  for await (const relative of new Bun.Glob('**/*.{ts,vue}').scan({
    cwd: directory,
    onlyFiles: true
  })) {
    count++
    const file = path.join(directory, relative)
    const source = await Bun.file(file).text()
    if (source.includes('@traptitech/traq-markdown-it')) {
      throw new Error(file + ': retired package dependency')
    }

    for (const specifier of importSpecifiers(file, source)) {
      validateTypescriptDependency({
        owner,
        root: packageRoot(owner),
        file,
        specifier,
        manifest,
        owners: byName
      })
    }

    if (owner !== 'core' && /interface (?:Node|Document)\s*[<{]/.test(source)) {
      throw new Error(file + ': redeclared AST')
    }
  }

  console.log(
    owner + ': ' + count + ' TypeScript modules follow owner dependencies'
  )
}
