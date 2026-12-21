import path from 'node:path'

import { packageRoot, repositoryRoot } from '../../workspace/paths.ts'
import { fingerprintFiles, sha256 } from '../infrastructure/files.ts'
import { artifactSchema } from '../protocol/comparison.ts'
import { type Infer, parse } from '../protocol/schema.ts'

export async function candidateArtifacts(
  wasm: string,
  plainTextWorker?: string
): Promise<Infer<typeof artifactSchema>> {
  const metadata = await Bun.file(
    path.join(path.dirname(wasm), 'contract.json')
  ).json()

  const wasmSha256 = await sha256(wasm)
  if (metadata.sha256 !== wasmSha256) {
    throw new Error(
      'Candidate Wasm does not match its artifact manifest; rebuild runtime-traq'
    )
  }

  const roots = (
    [
      'core',
      'plugin-commonmark',
      'plugin-extensions',
      'plugin-traq',
      'profile-traq',
      'runtime-traq',
      'sdk'
    ] as const
  ).map(owner => path.join(packageRoot(owner), 'dist'))

  const files = roots.flatMap(root =>
    [
      ...new Bun.Glob('**/*.{js,json}').scanSync({ cwd: root, onlyFiles: true })
    ].map(file => path.relative(repositoryRoot, path.join(root, file)))
  )
  if (!files.length) {
    throw new Error('Build the candidate TypeScript packages before comparison')
  }

  return parse(artifactSchema, {
    wasmSha256,
    workerSha256: plainTextWorker
      ? { plainText: await sha256(plainTextWorker) }
      : {},
    javascriptSha256: await fingerprintFiles(repositoryRoot, files),
    contractId: metadata.contractId,
    sourceFingerprint: metadata.provenance?.sourceFingerprint
  })
}
