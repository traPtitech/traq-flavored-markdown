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
  type MessageExtraction,
  type MessageExtractorOptions,
  type PlainTextRendererOptions,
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
  EmbeddedInfo,
  EmbeddedKind,
  MessageExtraction,
  MessageExtractorOptions,
  PlainTextRendererOptions,
  References,
  WhitespacePolicy
} from './generated/processing.js'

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

  return value
}

function decodeText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TypeError('Malformed Wasm text result')
  }

  return value
}
