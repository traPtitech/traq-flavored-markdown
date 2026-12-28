import type { DeepReadonly } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import { MarkdownError, type Output } from '@traq-flavored-markdown/sdk'
import {
  nativeOutput,
  snapshotConfiguration
} from '@traq-flavored-markdown/sdk/spi'

import {
  operations,
  processingExtension,
  processingLimits
} from './generated/abi.js'
import {
  type DocumentProjection,
  type MessageExtractorOptions,
  type PlainTextRendererOptions,
  type MessageExtraction as WireMessageExtraction,
  isMessageExtraction,
  isMessageExtractorOptions,
  isPlainTextRendererOptions
} from './generated/processing.js'
import { decodeReferenceEmbedding } from './reference-embedding.js'

export { processingExtension }
export {
  type ReferenceEmbeddingCandidate,
  type ReferenceEmbeddingPlan,
  mentionsUser
} from '@traq-flavored-markdown/profile-traq/messages'
export type { ReferenceKind } from '@traq-flavored-markdown/plugin-traq/nodes'
export type {
  EmbeddedKind,
  MessageExtractorOptions,
  PlainTextRendererOptions,
  WhitespacePolicy
} from './generated/processing.js'

export type MessageExtraction = DeepReadonly<WireMessageExtraction>
export type References = MessageExtraction['references']
export type EmbeddedInfo = References['embeddings'][number]

const documentProjection = {
  extension: processingExtension,
  operations
}

interface ProjectionOptions<T> {
  name: string
  kind: Extract<DocumentProjection, { options: unknown }>['kind']
  validate(value: unknown): value is { origin?: string }
  decode(value: unknown): T
}

const extraction: ProjectionOptions<MessageExtraction> = {
  name: 'extractMessage',
  kind: 'extract',
  validate: isMessageExtractorOptions,
  decode: decodeExtraction
}

const rendering: ProjectionOptions<string> = {
  name: 'plainText',
  kind: 'plainText',
  validate: isPlainTextRendererOptions,
  decode: decodeText
}

export function plainText(
  options: PlainTextRendererOptions = {}
): Output<string> {
  return nativeOutput(configureProjection(rendering, options))
}

export function extractMessage(
  options: MessageExtractorOptions = {}
): Output<MessageExtraction> {
  return nativeOutput(configureProjection(extraction, options))
}

export const references = Object.freeze({
  embeddingPlan: nativeOutput({
    ...documentProjection,
    request: { kind: 'planReferenceEmbedding' },
    decode: decodeReferenceEmbedding
  }),
  unembeddedSource: nativeOutput({
    ...documentProjection,
    request: { kind: 'unembedReferences' },
    decode: decodeText
  })
})

function configureProjection<T>(
  projection: ProjectionOptions<T>,
  input: unknown
) {
  const operation = projection.name
  let options: unknown

  try {
    options = snapshotConfiguration(input)
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause.withOperation(operation)
    throw cause
  }

  if (!projection.validate(options)) {
    throw new MarkdownError(
      { code: 'invalid_request', message: 'Invalid processing options' },
      operation
    )
  }

  const originBytes = utf8ByteLength(options.origin ?? '')

  if (originBytes > processingLimits.originBytes) {
    throw new MarkdownError(
      {
        code: 'resource_limit',
        resource: 'origin_bytes',
        limit: processingLimits.originBytes,
        actual: originBytes,
        message: 'Origin byte limit exceeded'
      },
      operation
    )
  }

  return {
    ...documentProjection,
    request: { kind: projection.kind, options },
    decode: projection.decode
  }
}

function decodeExtraction(value: unknown): MessageExtraction {
  if (!isMessageExtraction(value)) {
    throw new TypeError('Malformed Wasm extraction')
  }

  // A single decoded result may feed multiple independent output transforms.
  const { references } = value

  for (const entry of references.embeddings) Object.freeze(entry)

  Object.freeze(references.embeddings)
  Object.freeze(references.channelLinks)
  Object.freeze(references.groupMentions)
  Object.freeze(references.mentions)
  Object.freeze(references)
  Object.freeze(value.attachments)
  Object.freeze(value.citations)
  return Object.freeze(value)
}

function decodeText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TypeError('Malformed Wasm text result')
  }

  return value
}
