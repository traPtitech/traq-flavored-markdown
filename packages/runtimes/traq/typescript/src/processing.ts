import type {
  DocumentSchema,
  NodeVariant,
  ReadonlyDocument
} from '@traq-flavored-markdown/core'
import { fields, string } from '@traq-flavored-markdown/core/validation'
import {
  type DocumentInput,
  type GrammarBuilder,
  type GrammarSource,
  type ParsedDocument,
  type Runtime,
  type RuntimeOptions,
  createRuntime
} from '@traq-flavored-markdown/sdk'

import { operations, processingExtension } from './generated/abi.js'
import {
  type Extraction,
  type ExtractorOptions,
  type PlainTextOptions,
  type ProcessorOptions,
  isExtraction
} from './generated/processing.js'

export { processingExtension }
export { embedReferences, mentionsUser } from './reference-embedding.js'
export type {
  EmbeddedInfo,
  EmbeddedKind,
  Extraction,
  ExtractorOptions,
  PlainTextOptions,
  ProcessingResult,
  ProcessorOptions,
  ReferenceEmbeddingCandidate,
  ReferenceEmbeddingPlan,
  ReferenceKind,
  References,
  WhitespacePolicy
} from './generated/processing.js'

export interface Extractor {
  extract(document: DocumentInput): Extraction
  dispose(): void
}

export interface PlainTextRenderer {
  render(document: DocumentInput): string
  dispose(): void
}

export interface ProcessedDocument<V extends NodeVariant = NodeVariant> {
  readonly context: ParsedDocument<V>
  readonly extraction: Extraction
  readonly plainText: string
}

export interface Processor<V extends NodeVariant = NodeVariant> {
  process(source: string): ProcessedDocument<V>
  processInline(source: string): ProcessedDocument<V>
  dispose(): void
}

export type ProcessingGrammar<V extends NodeVariant = NodeVariant> =
  GrammarSource | GrammarBuilder<V>

export interface TraqProcessing<V extends NodeVariant = NodeVariant> {
  readonly supportsProcessing: boolean
  createExtractor(options?: ExtractorOptions): Extractor
  createPlainTextRenderer(options?: PlainTextOptions): PlainTextRenderer
  createProcessor(
    source: ProcessingGrammar<V>,
    options?: ProcessorOptions
  ): Processor<V>
}

export type TraqRuntime<V extends NodeVariant = NodeVariant> = Runtime<V> &
  TraqProcessing<V>

export async function createTraqRuntime<V extends NodeVariant>(
  bytes: Uint8Array | WebAssembly.Module,
  schema: DocumentSchema<V>,
  options: RuntimeOptions = {}
): Promise<TraqRuntime<V>> {
  const runtime = await createRuntime(bytes, schema, {
    extensions: [processingExtension, ...(options.extensions ?? [])]
  })

  return Object.freeze({ ...runtime, ...attachProcessing(runtime) })
}

/** Binds the traQ operations to an SDK runtime registered with processingExtension. */
export function attachProcessing<V extends NodeVariant>(
  runtime: Runtime<V>
): TraqProcessing<V> {
  const processing: TraqProcessing<V> = {
    supportsProcessing: runtime.supportsExtension(processingExtension),

    createExtractor(options = {}) {
      const session = runtime.openExtension(
        processingExtension,
        operations.configureExtractor,
        options
      )

      return Object.freeze({
        extract: (document: DocumentInput) =>
          session.call(operations.extract, document, decodeExtraction),
        dispose: session.dispose
      })
    },

    createPlainTextRenderer(options = {}) {
      const session = runtime.openExtension(
        processingExtension,
        operations.configureRenderer,
        options
      )

      return Object.freeze({
        render: (document: DocumentInput) =>
          session.call(operations.render, document, decodeText),
        dispose: session.dispose
      })
    },

    createProcessor(source, options = {}) {
      const grammar =
        'configuration' in source
          ? source.configuration()
          : runtime.grammar(source).configuration()
      const session = runtime.openExtension(
        processingExtension,
        operations.configureProcessor,
        { grammar, options }
      )

      return Object.freeze({
        process: (source: string) =>
          session.call(operations.process, source, decodeProcessed, 0),
        processInline: (source: string) =>
          session.call(operations.process, source, decodeProcessed, 1),
        dispose: session.dispose
      })
    }
  }

  return Object.freeze(processing)

  function decodeProcessed(value: unknown): ProcessedDocument<V> {
    if (
      !fields(value, {
        document: isDocument,
        extraction: isExtraction,
        plainText: string
      })
    ) {
      throw new TypeError('Malformed Wasm processing result')
    }

    return Object.freeze({
      context: runtime.schema.createDocument(value.document),
      extraction: value.extraction,
      plainText: value.plainText
    })
  }
}

function decodeExtraction(value: unknown): Extraction {
  if (!isExtraction(value)) throw new TypeError('Malformed Wasm extraction')
  return value
}

function decodeText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new TypeError('Malformed Wasm text result')
  }

  return value
}

function isDocument(value: unknown): value is ReadonlyDocument {
  return fields(value, { source: string, children: Array.isArray })
}
