import type {
  DocumentContext,
  DocumentInput
} from '@traq-flavored-markdown/core'

import type { NodeVariant } from '../generated/nodes.js'
import type { GrammarPresetId } from '../generated/presets.js'
import type {
  Extraction,
  ExtractorOptions,
  PlainTextOptions,
  ProcessingResult,
  ProcessorOptions
} from '../generated/processing.js'
import type { ParsedSyntax } from './syntax.js'

export type { ParsedSyntax } from './syntax.js'

/** An immutable, validated result that all document consumers can reuse. */
export type ParsedDocument = DocumentContext<NodeVariant>
export type { DocumentInput } from '@traq-flavored-markdown/core'

export interface Parser {
  parse(source: string): ParsedDocument
  parseInline(source: string): ParsedDocument
  parseWithSyntax(source: string): ParsedSyntax
  parseInlineWithSyntax(source: string): ParsedSyntax
  dispose(): void
}

export interface Extractor {
  extract(document: DocumentInput): Extraction
  dispose(): void
}

export interface PlainTextRenderer {
  render(document: DocumentInput): string
  dispose(): void
}

export interface ProcessedDocument extends Omit<ProcessingResult, 'document'> {
  readonly context: ParsedDocument
}

export interface Processor {
  process(source: string): ProcessedDocument
  processInline(source: string): ProcessedDocument
  dispose(): void
}

export interface Runtime {
  createParser(preset: GrammarPresetId): Parser
  createExtractor(options?: ExtractorOptions): Extractor
  createPlainTextRenderer(options?: PlainTextOptions): PlainTextRenderer

  createProcessor(
    preset: GrammarPresetId,
    options?: ProcessorOptions
  ): Processor

  dispose(): void
}
