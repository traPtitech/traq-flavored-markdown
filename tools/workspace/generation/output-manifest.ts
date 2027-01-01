import { createHash } from 'node:crypto'
import { link, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  type Output,
  OutputPlan,
  outputPath
} from '../../contracts/model/outputs.ts'
import { isRecord, readJson } from '../../infrastructure/json.ts'
import { type NpmOwner, isNpmOwner } from '../descriptor.ts'
import { hasErrorCode } from '../infrastructure/errors.ts'
import { gofmtPath } from '../infrastructure/go.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { packagePath, repositoryRoot } from '../paths.ts'

export const outputIndex = '.generated-outputs.json'

type OutputIndex = { version: 1; outputs: Omit<Output<NpmOwner>, 'source'>[] }

export class OutputManifest extends OutputPlan<NpmOwner> {
  constructor() {
    super(isNpmOwner)
  }

  addPackageFile(owner: NpmOwner, relative: string, source: string) {
    return this.add(owner, packagePath(owner, outputPath(relative)), source)
  }
}

export async function readOutputIndex(root: string): Promise<OutputIndex> {
  try {
    const index = await readJson(path.join(root, outputIndex))
    if (
      !isRecord(index) ||
      index.version !== 1 ||
      !Array.isArray(index.outputs)
    ) {
      throw new Error('Invalid generated output index')
    }

    const paths = new Set<string>()
    const entries: unknown[] = index.outputs
    const outputs = entries.map(output => {
      if (!isRecord(output) || typeof output.path !== 'string') {
        throw new Error('Invalid generated output owner or path')
      }

      const { owner } = output
      if (!isNpmOwner(owner)) {
        throw new Error('Invalid generated output owner or path')
      }

      const normalized = outputPath(output.path)
      if (normalized !== output.path || paths.has(normalized.toLowerCase())) {
        throw new Error('Duplicate or noncanonical generated output path')
      }

      paths.add(normalized.toLowerCase())
      return { owner, path: normalized }
    })

    return { version: 1, outputs }
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) {
      return { version: 1, outputs: [] }
    }

    throw error
  }
}

function destination(root: string, relative: string) {
  const result = path.resolve(root, relative)
  if (!result.startsWith(path.resolve(root) + path.sep)) {
    throw new Error('Generated output escapes workspace: ' + relative)
  }

  return result
}

type GeneratedFile = Output<NpmOwner>
const pendingIndex = '.generated-outputs.pending.json'

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

async function formatter() {
  const prettier = await import('prettier')
  const config = await prettier.resolveConfig(
    path.join(repositoryRoot, 'prettier.config.ts')
  )

  return async (output: GeneratedFile) => {
    let source = output.source

    if (output.path.endsWith('.ts')) {
      source = await prettier.format(source, {
        ...config,
        parser: 'typescript'
      })
    }

    if (output.path.endsWith('.go')) {
      const formatter = Bun.spawn([await gofmtPath()], {
        stdin: new Blob([source]),
        stdout: 'pipe',
        stderr: 'pipe'
      })

      const [formatted, errors, status] = await Promise.all([
        new Response(formatter.stdout).text(),
        new Response(formatter.stderr).text(),
        formatter.exited
      ])
      if (status !== 0) throw new Error(`gofmt ${output.path}: ${errors}`)

      source = formatted
    }

    return source
  }
}

async function existingFile(file: string) {
  try {
    return await lstat(file)
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error
    return undefined
  }
}

/** Only a matching interrupted plan may claim files absent from the current index. */
async function readPending(root: string, previous: OutputIndex) {
  const file = path.join(root, pendingIndex)
  if (!(await existingFile(file))) return

  const pending = await readJson(file)
  if (
    !isRecord(pending) ||
    pending.version !== 1 ||
    typeof pending.plan !== 'string'
  ) {
    throw new Error('Invalid pending generation')
  }

  if (pending.next === digest(JSON.stringify(previous))) {
    // The previous process committed the index before it stopped.
    await rm(file)
    return
  }

  return pending.plan
}

export async function applyOutputManifest(
  root: string,
  manifest: OutputManifest
) {
  const previous = await readOutputIndex(root)
  const pending = await readPending(root, previous)
  const owned = manifest.owners
  const planned = manifest.outputs
  const outputs = [...planned.values()].sort((a, b) =>
    a.path.localeCompare(b.path, 'en')
  )
  const prior = new Map(
    previous.outputs.map(output => [output.path.toLowerCase(), output])
  )
  const retained = previous.outputs.filter(output => !owned.has(output.owner))
  const index: OutputIndex = {
    version: 1,
    outputs: [
      ...retained,
      ...outputs.map(({ owner, path }) => ({ owner, path }))
    ].sort((a, b) => a.path.localeCompare(b.path, 'en'))
  }

  const format = await formatter()
  await mkdir(root, { recursive: true })

  // Stage on the destination volume so publication and index replacement are atomic.
  await withTempDirectory(
    '.generated-stage-',
    async staging => {
      const changed: GeneratedFile[] = []
      const additions = []

      for (const output of outputs) {
        const key = output.path.toLowerCase()
        const owner = prior.get(key)
        if (
          key === outputIndex ||
          key === pendingIndex ||
          (owner &&
            (owner.owner !== output.owner || owner.path !== output.path))
        ) {
          throw new Error('Generated output ownership conflict: ' + output.path)
        }

        const file = destination(root, output.path)
        const current = await existingFile(file)
        const source = await format(output)
        const matches =
          current?.isFile() && (await Bun.file(file).text()) === source

        if (!owner) {
          if (current && (!pending || !matches)) {
            throw new Error(
              'Refusing to overwrite unmanaged output: ' + output.path
            )
          }

          additions.push([output.path, digest(source)])
        }

        // Cargo tracks generated Rust inputs by timestamp.
        if (matches) continue

        await Bun.write(destination(staging, output.path), source)
        changed.push(output)
      }

      const plan = digest(JSON.stringify({ previous, index, additions }))
      const journal = path.join(root, pendingIndex)

      if (pending !== undefined && pending !== plan) {
        throw new Error(
          'Resume the interrupted generation with the same output plan'
        )
      }

      if (additions.length && pending === undefined) {
        const receipt = {
          version: 1,
          plan,
          next: digest(JSON.stringify(index))
        }
        const staged = path.join(staging, pendingIndex)
        await writeFile(staged, JSON.stringify(receipt))
        await link(staged, journal)
      }

      for (const output of changed) {
        const target = destination(root, output.path)
        const staged = destination(staging, output.path)
        await mkdir(path.dirname(target), { recursive: true })

        if (prior.has(output.path.toLowerCase())) {
          await rename(staged, target)
        } else {
          // Do not replace an unmanaged file created after the initial check.
          await link(staged, target)
        }
      }

      for (const output of previous.outputs) {
        if (owned.has(output.owner) && !planned.has(output.path)) {
          await rm(destination(root, output.path), { force: true })
        }
      }

      const file = path.join(root, outputIndex)
      const source = JSON.stringify(index, null, 2) + '\n'
      const current = Bun.file(file)

      if (!(await current.exists()) || (await current.text()) !== source) {
        const staged = path.join(staging, outputIndex)
        await writeFile(staged, source)
        await rename(staged, file)
      }

      if (additions.length) await rm(journal, { force: true })
    },
    root
  )

  return outputs.map(output => destination(root, output.path))
}
