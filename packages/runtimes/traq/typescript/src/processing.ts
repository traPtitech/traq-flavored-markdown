import type { Document, NodeVariant } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import { MarkdownError, type Output } from '@traq-flavored-markdown/sdk'
import {
  type Runtime,
  type WasmOperation,
  type WasmSession,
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

interface Consumer<T> {
  name: string
  kind: Extract<DocumentProjection, { options: unknown }>['kind']
  configure: WasmOperation<'json'> & { readonly params: readonly [] }
  operation: WasmOperation<'document'> & { readonly params: readonly [] }
  validate(value: unknown): value is { origin?: string }
  decode(value: unknown): T
}

const extraction: Consumer<MessageExtraction> = {
  name: 'extractMessage',
  kind: 'extract',
  configure: operations.configureExtractor,
  operation: operations.extract,
  validate: isMessageExtractorOptions,
  decode: decodeExtraction
}

const rendering: Consumer<string> = {
  name: 'plainText',
  kind: 'plainText',
  configure: operations.configureRenderer,
  operation: operations.render,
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

export interface MessageExtractor
  extends Disposable, Output<MessageExtraction> {
  extract(document: Document): MessageExtraction
  dispose(): void
}

export interface PlainTextRenderer extends Disposable, Output<string> {
  render(document: Document): string
  dispose(): void
}

export interface TraqProcessing {
  createMessageExtractor(options?: MessageExtractorOptions): MessageExtractor
  createPlainTextRenderer(options?: PlainTextRendererOptions): PlainTextRenderer
}

export type TraqRuntime<V extends NodeVariant = NodeVariant> = Pick<
  Runtime<V>,
  'capabilities' | 'compile' | 'prepare' | 'dispose' | typeof Symbol.dispose
> &
  TraqProcessing

export function attachProcessing(runtime: Runtime): TraqProcessing {
  const processing: TraqProcessing = {
    createMessageExtractor(options = {}) {
      const { projection, run, dispose } = bindConsumer(
        runtime,
        extraction,
        options
      )
      return nativeOutput(projection, {
        extract: run,
        dispose,
        [Symbol.dispose]: dispose
      })
    },
    createPlainTextRenderer(options = {}) {
      const { projection, run, dispose } = bindConsumer(
        runtime,
        rendering,
        options
      )
      return nativeOutput(projection, {
        render: run,
        dispose,
        [Symbol.dispose]: dispose
      })
    }
  }

  return Object.freeze(processing)
}

function configureProjection<T>(
  consumer: Consumer<T>,
  input: unknown,
  runtime?: Runtime
) {
  const operation = runtime ? consumer.configure.name : consumer.name
  let options: unknown

  try {
    options = runtime
      ? runtime.snapshotConfiguration(input)
      : snapshotConfiguration(input)
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause.withOperation(operation)
    throw cause
  }

  if (!consumer.validate(options)) {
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
    request: { kind: consumer.kind, options },
    decode: consumer.decode
  }
}

function bindConsumer<T>(
  runtime: Runtime,
  consumer: Consumer<T>,
  input: unknown
) {
  const { configure, operation } = consumer
  runtime.checkOpen(configure.name)
  if (!runtime.supportsExtension(processingExtension)) {
    throw new MarkdownError(
      {
        code: 'contract_mismatch',
        message: 'Wasm processing extension is unavailable'
      },
      configure.name
    )
  }

  const configured = configureProjection(consumer, input, runtime)
  let session: WasmSession | undefined
  let disposed = false

  function check() {
    runtime.checkOpen(operation.name)
    if (disposed) {
      throw new MarkdownError(
        { code: 'disposed', message: 'Processor is disposed' },
        operation.name
      )
    }
  }

  const projection = {
    ...configured,
    runtime,
    check
  }

  function run(document: Document) {
    check()
    session ??= runtime.openExtension(
      processingExtension,
      configure,
      configured.request.options
    )
    return session.call(operation, document, configured.decode)
  }

  function dispose() {
    disposed = true
    session?.dispose()
    session = undefined
  }

  return { projection, run, dispose }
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
