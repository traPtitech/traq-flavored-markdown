import type { Document, NodeVariant } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import { MarkdownError, type Output } from '@traq-flavored-markdown/sdk'
import {
  type Runtime,
  type WasmOperation,
  type WasmSession,
  nativeOutput
} from '@traq-flavored-markdown/sdk/spi'

import {
  operations,
  processingExtension,
  processingLimits
} from './generated/abi.js'
import {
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
  'capabilities' | 'compile' | 'dispose' | typeof Symbol.dispose
> &
  TraqProcessing

export function attachProcessing(runtime: Runtime): TraqProcessing {
  const processing: TraqProcessing = {
    createMessageExtractor(options = {}) {
      const { projection, run, dispose } = bindConsumer(
        runtime,
        operations.configureExtractor,
        operations.extract,
        'extract',
        options,
        isMessageExtractorOptions,
        decodeExtraction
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
        operations.configureRenderer,
        operations.render,
        'plainText',
        options,
        isPlainTextRendererOptions,
        decodeText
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

function bindConsumer<T>(
  runtime: Runtime,
  configure: WasmOperation<'json'> & { readonly params: readonly [] },
  operation: WasmOperation<'document'> & { readonly params: readonly [] },
  kind: string,
  input: { origin?: string },
  validate: (options: unknown) => options is { origin?: string },
  decode: (value: unknown) => T
) {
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

  const options = runtime.snapshotConfiguration(input)
  if (!validate(options)) {
    throw new MarkdownError(
      { code: 'invalid_request', message: 'Invalid processing options' },
      configure.name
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
      configure.name
    )
  }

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
    ...documentProjection,
    runtime,
    request: { kind, options },
    decode,
    check
  }

  function run(document: Document) {
    check()
    session ??= runtime.openExtension(processingExtension, configure, options)
    return session.call(operation, document, decode)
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
