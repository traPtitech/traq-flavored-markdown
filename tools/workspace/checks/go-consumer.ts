import path from 'node:path'

import { publishedGoModule } from '../go-workspace.ts'
import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { repositoryRoot } from '../paths.ts'
import { goVersion } from '../release/version.ts'

async function go(directory: string, args: string[], remote: boolean) {
  return captureProcess('go', args, directory, {
    env: {
      ...Bun.env,
      GOWORK: 'off',
      ...(remote ? { GOPROXY: 'direct' } : {})
    }
  })
}

async function checkGoConsumer(version: string, remote = false) {
  goVersion(version)
  const { path: module } = publishedGoModule
  await withTempDirectory('markdown-go-consumer-', async directory => {
    const replacement = remote
      ? ''
      : `\nreplace ${module} => ${JSON.stringify(repositoryRoot.replaceAll('\\', '/'))}\n`
    await Bun.write(
      path.join(directory, 'go.mod'),
      `module example.com/markdown-go-consumer\n\ngo 1.27.0\n\nrequire ${module} ${version}\n${replacement}`
    )

    async function loadConsumer(name: 'sdk' | 'runtime') {
      const file = path.join(
        repositoryRoot,
        'tests/package-consumer/testdata/go',
        name + '_test.go'
      )

      await Bun.write(path.join(directory, 'consumer_test.go'), Bun.file(file))
      await go(directory, ['mod', 'tidy'], remote)

      const resolved = await go(
        directory,
        ['list', '-m', '-f', '{{.Version}}', module],
        remote
      )
      if (resolved.trim() !== version) {
        throw new Error(
          name +
            ': expected Go module ' +
            version +
            ', resolved ' +
            resolved.trim()
        )
      }
    }

    await loadConsumer('sdk')

    const standalone = await go(
      directory,
      ['list', '-deps', '-test', './...'],
      remote
    )
    if (
      standalone
        .split(/\r?\n/)
        .some(pkg =>
          ['plugins', 'profiles', 'runtimes'].some(layer =>
            pkg.startsWith(`${module}/packages/${layer}/`)
          )
        )
    ) {
      throw new Error('The standalone Go SDK resolves plugin packages')
    }

    await loadConsumer('runtime')
    await go(directory, ['test', '-count=1', './...'], remote)
  })

  console.log(
    `External Go consumer passed with GOWORK=off (${remote ? 'published tag' : 'local release candidate'})`
  )
}

export async function main() {
  const [version, flag, ...rest] = Bun.argv.slice(2)
  if (rest.length || (flag && flag !== '--remote')) {
    throw new Error(
      'usage: bun tools/workspace/checks/go-consumer.ts [v<version> [--remote]]'
    )
  }

  const releaseVersion =
    version ??
    `v${(await readPackageManifest(path.join(repositoryRoot, 'package.json'))).version}`

  await checkGoConsumer(releaseVersion, flag === '--remote')
}

if (import.meta.main) await main()
