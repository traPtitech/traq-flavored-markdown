import type { Document, NodeVariant } from '@traq-flavored-markdown/core'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'
import { MarkdownError } from '@traq-flavored-markdown/sdk'
import {
  type Runtime,
  type WasmOperation,
  type WasmSession,
  nativeOutput
} from '@traq-flavored-markdown/sdk/spi'

import { operations, processingExtension } from './generated/abi.js'
import {
  type MessageExtraction,
  type MessageExtractorOptions,
  type PlainTextRendererOptions,
  isMessageExtraction,
  isMessageExtractorOptions,
  isPlainTextRendererOptions,
  isReferenceEmbeddingPlan
} from './generated/processing.js'
import { bindPlan } from './reference-embedding.js'

export { processingExtension }
export {
  type ReferenceEmbeddingPlan,
  mentionsUser
} from './reference-embedding.js'
export type {
  EmbeddedInfo,
  EmbeddedKind,
  MessageExtraction,
  MessageExtractorOptions,
  PlainTextRendererOptions,
  ReferenceEmbeddingCandidate,
  ReferenceKind,
  References,
  WhitespacePolicy
} from './generated/processing.js'

const documentProjection = {
  extension: processingExtension,
  operation: operations.projectDocument
}

export const planReferenceEmbedding = nativeOutput({
  ...documentProjection,
  request: { kind: 'planReferenceEmbedding' },
  decode(value, source) {
    if (!isReferenceEmbeddingPlan(value)) {
      throw new TypeError('Malformed Wasm reference embedding plan')
    }

    return bindPlan(source, value)
  }
})

export const unembedReferences = nativeOutput({
  ...documentProjection,
  request: { kind: 'unembedReferences' },
  decode: decodeText
})

export interface MessageExtractor extends Disposable {
  extract(document: Document): MessageExtraction
  dispose(): void
}

export interface PlainTextRenderer extends Disposable {
  render(document: Document): string
  dispose(): void
}

export interface TraqProcessing {
  createMessageExtractor(options?: MessageExtractorOptions): MessageExtractor
  createPlainTextRenderer(options?: PlainTextRendererOptions): PlainTextRenderer
}

export type TraqRuntime<V extends NodeVariant = NodeVariant> = Pick<
  Runtime<V>,
  'capabilities' | 'createParser' | 'dispose' | typeof Symbol.dispose
> &
  TraqProcessing

export function attachProcessing(runtime: Runtime): TraqProcessing {
  const processing: TraqProcessing = {
    createMessageExtractor(options = {}) {
      const { run, dispose } = bindConsumer(
        runtime,
        operations.configureExtractor,
        operations.extract,
        'extract',
        options,
        isMessageExtractorOptions,
        decodeExtraction
      )
      return Object.freeze({ extract: run, dispose, [Symbol.dispose]: dispose })
    },
    createPlainTextRenderer(options = {}) {
      const { run, dispose } = bindConsumer(
        runtime,
        operations.configureRenderer,
        operations.render,
        'plainText',
        options,
        isPlainTextRendererOptions,
        decodeText
      )
      return Object.freeze({ render: run, dispose, [Symbol.dispose]: dispose })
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

  if (utf8ByteLength(options.origin ?? '') > 2048) {
    throw new MarkdownError(
      {
        code: 'resource_limit',
        resource: 'origin_bytes',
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

  const run = nativeOutput(
    {
      ...documentProjection,
      runtime,
      request: { kind, options },
      decode,
      check
    },
    document => {
      check()
      session ??= runtime.openExtension(processingExtension, configure, options)
      return session.call(operation, document, decode)
    }
  )

  function dispose() {
    disposed = true
    session?.dispose()
    session = undefined
  }

  return { run, dispose }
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
