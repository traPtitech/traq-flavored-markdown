import { extensionProtocol } from '../../../../tools/contracts/model/abi.ts'
import type {
  ArtifactManifest,
  Operation
} from '../../../../tools/contracts/model/manifest.ts'
import {
  type ContractModule,
  contractModule
} from '../../../../tools/contracts/model/module.ts'

export const processingExtensionName = 'traq.processing'

function checkProjectionRequest(
  contracts: ContractModule,
  operations: Record<string, Operation>,
  name: string
) {
  const schema = operations[name]?.requestSchema
  if (!schema) throw new Error('Missing request schema for ' + name)

  const request = contracts.definitions.get(schema)?.shape
  const jobs =
    request?.kind === 'object'
      ? request.fields.find(field => field.name === 'jobs')
      : undefined

  if (
    !jobs?.required ||
    jobs.shape.kind !== 'array' ||
    jobs.shape.items.kind !== 'reference' ||
    jobs.shape.items.name !== 'DocumentProjection'
  ) {
    throw new Error('Expected DocumentProjection jobs in ' + schema)
  }
}

// Both entry points must accept the same job variants and decode the same results.
function checkProjections(
  contracts: ContractModule,
  operations: Record<string, Operation>
) {
  checkProjectionRequest(contracts, operations, 'prepareParser')
  checkProjectionRequest(contracts, operations, 'configureProcessor')

  const projection = contracts.definitions.get('DocumentProjection')?.shape
  if (projection?.kind !== 'union' || projection.discriminator !== 'kind') {
    throw new Error('Missing DocumentProjection union tagged by kind')
  }

  const prepared = operations.parsePrepared?.projections
  const direct = operations.process?.projections
  if (!prepared || !direct) throw new Error('Missing projection results')

  const variants = contracts.variants(projection)

  for (const { tag, fields } of variants) {
    const options = fields.find(field => field.name === 'options')?.shape
    if (options && options.kind !== 'reference') {
      throw new Error('Invalid projection options for ' + tag)
    }

    const preparedJob = prepared[tag]
    const directJob = direct[tag]
    if (
      !preparedJob ||
      !directJob ||
      preparedJob.options !== options?.name ||
      directJob.options !== preparedJob.options ||
      directJob.result !== preparedJob.result
    ) {
      throw new Error('Inconsistent projection contract for ' + tag)
    }
  }

  if (
    variants.length !== Object.keys(prepared).length ||
    variants.length !== Object.keys(direct).length
  ) {
    throw new Error('Unexpected projection results')
  }
}

export type ProcessingContract = ReturnType<typeof processingContract>

export function processingContract(manifest: ArtifactManifest) {
  const { originBytes, projectionJobs } = manifest.processingLimits
  if (originBytes === undefined || projectionJobs === undefined) {
    throw new Error('Missing traQ processing limits')
  }

  const { id, operations, exports, bindings } = extensionProtocol(
    manifest,
    new Set(manifest.processingOperations)
  )
  const contracts = contractModule(bindings)
  checkProjections(contracts, operations)

  return {
    contracts,
    operations,
    extension: { name: processingExtensionName, id, exports },
    originBytes
  }
}
