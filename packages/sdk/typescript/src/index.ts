export { createRuntime } from './runtime/index.js'
export type {
  Parser,
  ParsedDocument,
  ParsedSyntax,
  DocumentInput,
  Extractor,
  PlainTextRenderer,
  Processor,
  ProcessedDocument,
  Runtime
} from './runtime/index.js'
export { MarkdownError } from './runtime/errors.js'
export type { MarkdownErrorCode } from './runtime/errors.js'
export type { ParsePhase } from './generated/abi.js'
export type { NodeSyntax, SyntaxTree } from './runtime/syntax.js'
export type {
  ExtractorOptions,
  PlainTextOptions,
  ProcessorOptions,
  ProcessingResult,
  WhitespacePolicy,
  Extraction,
  References,
  EmbeddedInfo,
  EmbeddedKind,
  ReferenceEmbeddingPlan,
  ReferenceEmbeddingCandidate,
  ReferenceKind,
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind,
  SyntaxSpan
} from './generated/processing.js'
export type { GrammarPresetId } from './generated/presets.js'
export { isGrammarPresetId, presets } from './generated/presets.js'
export { isKnownNode, schema } from './generated/nodes.js'
export type {
  MutableDocument,
  MutableNode,
  ReadonlyDocument,
  ReadonlyNode,
  NodeVariant
} from './generated/nodes.js'
export {
  embedReferences,
  mentionsUser
} from './traq/messages/reference-embedding.js'
export {
  analyzeMessage,
  endsWithResourceCard
} from './traq/messages/analysis.js'
export type { MessageAnalysis, MessageLink } from './traq/messages/analysis.js'
export { parseResourceCardUrl } from './traq/messages/cards.js'
export type { ResourceCard } from './traq/messages/cards.js'
