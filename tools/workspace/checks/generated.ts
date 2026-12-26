import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'

import {
  outputIndex,
  readOutputIndex
} from '../../contracts/io/output-manifest.ts'
import { hasBindings } from '../descriptor.ts'
import { generateBindings } from '../generate.ts'
import { hasErrorCode } from '../infrastructure/errors.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { type PackageName, repositoryRoot } from '../paths.ts'

export type GeneratedTargets = {
  directories: string[]
  files: string[]
}

const indexedTargets = async (
  root: string,
  owner?: PackageName
): Promise<GeneratedTargets> => ({
  directories: [],
  files: [
    ...(owner ? [] : [outputIndex]),
    ...(await readOutputIndex(root)).outputs
      .filter(output => !owner || output.owner === owner)
      .map(output => output.path)
  ]
})

const hasDirectory = async (directory: string) => {
  try {
    return (await stat(directory)).isDirectory()
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return false

    throw error
  }
}

const snapshot = async (
  root: string,
  { directories, files: targetFiles }: GeneratedTargets
) => {
  const snapshotFiles = new Map<string, string>()

  const capture = async (relative: string) => {
    try {
      const hash = createHash('sha256')

      for await (const chunk of createReadStream(path.join(root, relative))) {
        hash.update(chunk)
      }

      snapshotFiles.set(relative, hash.digest('hex'))
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT')) throw error
    }
  }

  for (const file of targetFiles) await capture(file)

  for (const directory of directories) {
    const absolute = path.join(root, directory)

    if (await hasDirectory(absolute)) {
      for await (const relative of new Bun.Glob('**/*').scan({
        cwd: absolute,
        onlyFiles: true
      })) {
        await capture(path.join(directory, relative))
      }
    }
  }

  return snapshotFiles
}

export const generatedChanges = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>
) =>
  [...new Set([...before.keys(), ...after.keys()])]
    .filter(file => before.get(file) !== after.get(file))
    .map(file =>
      !before.has(file)
        ? '+ ' + file
        : !after.has(file)
          ? '- ' + file
          : '~ ' + file
    )

export async function checkGenerated(
  generate: (outputRoot: string) => Promise<unknown> = outputRoot =>
    generateBindings(undefined, undefined, outputRoot),
  targets?: GeneratedTargets,
  sourceRoot = repositoryRoot,
  owner?: PackageName
) {
  const source = await snapshot(
    sourceRoot,
    targets ?? (await indexedTargets(sourceRoot, owner))
  )

  await withTempDirectory('generated-check-', async outputRoot => {
    await generate(outputRoot)

    const expected = await snapshot(
      outputRoot,
      targets ?? (await indexedTargets(outputRoot, owner))
    )

    const changes = generatedChanges(source, expected)
    if (changes.length) {
      throw new Error(
        `Generated files are out of date:\n${changes.join('\n')}\nRun bun run generate.`
      )
    }
  })
}

/** Check exactly one artifact owner, including added and retired outputs. */
export function checkGeneratedOwner(
  owner: PackageName,
  generate = generateBindings
) {
  if (!hasBindings(owner)) return Promise.resolve()

  return checkGenerated(
    outputRoot => generate(owner, undefined, outputRoot),
    undefined,
    repositoryRoot,
    owner
  )
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) await checkGenerated()
