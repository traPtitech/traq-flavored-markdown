import type {
  Document as CoreDocument,
  Node as CoreNode
} from '@traq-flavored-markdown/core'
import type { NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import type { SyntaxDocument as SdkSyntaxDocument } from '@traq-flavored-markdown/sdk'

export {
  ast,
  commonmark,
  grammarOf,
  minimal,
  v1
} from '@traq-flavored-markdown/profile-traq'
export {
  Grammar,
  combine,
  type CompiledGrammar,
  type GrammarCatalog,
  type GrammarConfiguration,
  type Output,
  type Parser,
  type Processor,
  type ParsePhase,
  type Plugin,
  type Runtime,
  type RuntimeCapabilities,
  MarkdownError,
  type MarkdownErrorCode
} from '@traq-flavored-markdown/sdk'
export {
  DocumentValidationError,
  type SourceEdit,
  SourceEditError,
  SourceText,
  type Span
} from '@traq-flavored-markdown/core'

export type { NodeVariant }
export type Document = CoreDocument<NodeVariant>
export type SyntaxDocument = SdkSyntaxDocument<NodeVariant>
export type Node = CoreNode<NodeVariant>
export {
  extractMessage,
  mentionsUser,
  plainText,
  references
} from './processing.js'
export type {
  MessageExtraction,
  MessageExtractorOptions,
  PlainTextRendererOptions,
  ReferenceEmbeddingPlan,
  ReferenceEmbeddingCandidate,
  ReferenceKind,
  References,
  EmbeddedInfo,
  EmbeddedKind,
  SpoilerPolicy,
  WhitespacePolicy
} from './processing.js'
