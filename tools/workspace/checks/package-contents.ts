import path from 'node:path'

import { jsonObject, jsonString, readJson } from '../infrastructure/json.ts'
import { readNpmPack } from '../infrastructure/npm-pack.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { readNpmPackageGraph } from '../package-graph.ts'
import { packageRoot, repositoryRoot, runtimeTraqRoot } from '../paths.ts'
import { checkIsolatedPackages, installPacked } from './isolated-packages.ts'

const capture = (command: string, args: string[], cwd: string) =>
  captureProcess(command, args, cwd, {
    log: message => console.log(`[check:package] ${message}`)
  })

const bun = Bun.argv[0]
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

const workspace = await readNpmPackageGraph()
const { manifests } = workspace
const packageNames = workspace.graph.order

await withTempDirectory('markdown-packages-', async temporaryDirectory => {
  const archives: Record<string, string> = {}

  for (const owner of packageNames) {
    const manifest = manifests[owner]
    const cwd = packageRoot(owner)

    const packed = readNpmPack(
      await capture(
        npm,
        [
          'pack',
          '--json',
          '--ignore-scripts',
          '--pack-destination',
          temporaryDirectory
        ],
        cwd
      ),
      manifest.name
    )

    const archive = path.join(temporaryDirectory, packed.filename)
    archives[manifest.name] = `file:${archive.replaceAll('\\', '/')}`
    const files = new Set(packed.files.map(file => file.path))

    const exported = (value: unknown): string[] =>
      typeof value === 'string'
        ? value.includes('*')
          ? []
          : [value.replace(/^\.\//, '')]
        : value && typeof value === 'object'
          ? Object.values(value).flatMap(exported)
          : []

    const required = ['LICENSE', ...exported(manifest.exports)]

    if (owner === 'sdk') {
      required.push('dist/runtime/index.js', 'dist/runtime/index.d.ts')
    }

    for (const name of required) {
      if (!files.has(name)) throw new Error(`${owner}: missing ${name}`)
    }

    for (const name of files) {
      if (owner !== 'runtime-traq' && name.endsWith('.wasm')) {
        throw new Error(`${owner}: unexpected Wasm file ${name}`)
      }

      if (/^(?:typescript|crates|go|tests|node_modules)\//.test(name)) {
        throw new Error(`${owner}: shipped source ${name}`)
      }

      if (
        (owner === 'profile-traq' || owner === 'runtime-traq') &&
        /^dist\/editor[./]/.test(name)
      ) {
        throw new Error(`${owner}: shipped editor code ${name}`)
      }
    }
  }

  const tsc = path.join(
    path.dirname(
      Bun.fileURLToPath(import.meta.resolve('@typescript/native/package.json'))
    ),
    'bin/tsc'
  )

  await checkIsolatedPackages(workspace, archives, tsc)
  await installPacked(temporaryDirectory, archives, archives)

  for (const file of [
    'tests/support/markdown-host.ts',
    'tests/support/traq-markdown.ts'
  ]) {
    await Bun.write(
      path.join(temporaryDirectory, file),
      Bun.file(path.join(repositoryRoot, file))
    )
  }

  for (const name of ['sdk', 'renderer']) {
    const source = path.join('tests/package-consumer', name)
    const consumer = path.join(source, name + '.ts')

    if (name === 'renderer') {
      // The runtime consumer above proves that optional adapters are absent.
      // HTML consumers opt in explicitly before importing the adapter entrypoint.
      await capture(
        npm,
        [
          'install',
          '--ignore-scripts',
          '--no-save',
          '--no-audit',
          '--no-fund',
          '--registry=https://registry.npmjs.org',
          `highlight.js@${jsonString(manifests['plugin-commonmark'].peerDependencies?.['highlight.js'], 'plugin-commonmark peer highlight.js')}`,
          `katex@${jsonString(manifests['plugin-extensions'].peerDependencies?.['katex'], 'plugin-extensions peer katex')}`
        ],
        temporaryDirectory
      )
    }

    await Bun.write(
      path.join(temporaryDirectory, consumer),
      Bun.file(path.join(repositoryRoot, source, 'types.ts'))
    )

    await capture(
      bun,
      [
        tsc,
        '--noEmit',
        '--strict',
        ...(name === 'renderer' ? ['--exactOptionalPropertyTypes'] : []),
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        '--allowImportingTsExtensions',
        consumer
      ],
      temporaryDirectory
    )

    await Bun.write(
      path.join(temporaryDirectory, consumer),
      Bun.file(path.join(repositoryRoot, source, 'runtime.ts'))
    )

    const file = path.join(runtimeTraqRoot, 'dist', 'contract.json')
    const contract = jsonObject(await readJson(file), file)
    const digest = jsonString(contract.sha256, file + '.sha256')

    await Bun.stdout.write(
      await capture(bun, [consumer, digest], temporaryDirectory)
    )

    await Bun.stdout.write(
      await capture('node', [consumer, digest], temporaryDirectory)
    )
  }

  await withTempDirectory('markdown-editor-', async directory => {
    const editor = manifests['editor-vue']
    const adapter = manifests['editor-traq']
    const runtime = manifests['runtime-traq']
    await installPacked(
      directory,
      {
        vue: jsonString(
          editor.devDependencies?.vue,
          'editor-vue devDependency vue'
        ),
        [runtime.name]: archives[runtime.name],
        [adapter.name]: archives[adapter.name],
        [editor.name]: archives[editor.name]
      },
      archives
    )

    await Bun.write(
      `${directory}/editor-vue.ts`,
      Bun.file(path.join(packageRoot('editor-vue'), 'scripts', 'consumer.ts'))
    )

    await capture(
      bun,
      [
        tsc,
        '--noEmit',
        '--strict',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        'editor-vue.ts'
      ],
      directory
    )

    await capture(bun, ['editor-vue.ts'], directory)
    await capture('node', ['editor-vue.ts'], directory)
  })

  console.log(
    `${packageNames.length} packed packages: SDK, renderer, declarations, CSS and Wasm integration passed`
  )
})
