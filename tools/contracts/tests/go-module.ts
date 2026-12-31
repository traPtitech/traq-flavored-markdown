import path from 'node:path'

import { write } from 'bun'

import { repositoryRoot } from '../../workspace/paths.ts'

export async function writeModule(directory: string) {
  const root = repositoryRoot.replaceAll('\\', '/')

  const manifest = await Bun.file(path.join(root, 'go.mod')).text()
  const version = /^go (.+)$/m.exec(manifest)?.[1]
  if (!version) throw new Error('Missing Go version')

  await write(
    path.join(directory, 'go.mod'),
    'module example.com/contract\ngo ' +
      version +
      '\nrequire github.com/traPtitech/traq-flavored-markdown v0.0.0\nreplace github.com/traPtitech/traq-flavored-markdown => ' +
      JSON.stringify(root) +
      '\n'
  )
}
