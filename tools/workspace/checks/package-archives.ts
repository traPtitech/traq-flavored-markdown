import { readNpmPack } from '../infrastructure/npm-pack.ts'
import { captureProcess } from '../infrastructure/process.ts'
import type { NpmWorkspace } from '../package-graph.ts'
import { packageRoot } from '../paths.ts'
import { validateArchive } from './package-exports.ts'

export async function packWorkspace(
  { graph, manifests }: NpmWorkspace,
  destination?: string
) {
  const archives = []

  for (const owner of graph.order) {
    const manifest = manifests[owner]
    const output = await captureProcess(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      [
        'pack',
        '--json',
        '--ignore-scripts',
        ...(destination ? ['--pack-destination', destination] : ['--dry-run'])
      ],
      packageRoot(owner)
    )
    const packed = readNpmPack(output, manifest.name)
    if (packed.version !== manifest.version) {
      throw new Error(owner + ': unexpected archive version ' + packed.version)
    }

    validateArchive(
      owner,
      manifest.exports,
      new Set(packed.files.map(file => file.path))
    )

    archives.push({
      name: packed.name,
      filename: packed.filename,
      integrity: packed.integrity
    })
  }

  return archives
}
