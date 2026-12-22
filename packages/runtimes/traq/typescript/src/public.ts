import type {
  Document as CoreDocument,
  Node as CoreNode
} from '@traq-flavored-markdown/core'
import {
  type NodeVariant,
  schema
} from '@traq-flavored-markdown/profile-traq/nodes'
import type { SyntaxDocument as SdkSyntaxDocument } from '@traq-flavored-markdown/sdk'
import { createAst } from '@traq-flavored-markdown/sdk/spi'

export { grammarOf, v1 } from '@traq-flavored-markdown/profile-traq'
export {
  Grammar,
  combine,
  type CompiledGrammar,
  type Output,
  type Parser,
  type Plugin,
  MarkdownError,
  type MarkdownErrorCode
} from '@traq-flavored-markdown/sdk'
export { SourceText, type Span } from '@traq-flavored-markdown/core'

export type { NodeVariant }
export type Document = CoreDocument<NodeVariant>
export type SyntaxDocument = SdkSyntaxDocument<NodeVariant>
export const ast = createAst(schema)
export type Node = CoreNode<NodeVariant>
export type { BundledRuntime as Runtime } from './bundled.js'
export { mentionsUser, references } from './processing.js'
export type {
  MessageExtractor,
  MessageExtraction,
  MessageExtractorOptions,
  PlainTextRenderer,
  PlainTextRendererOptions,
  ReferenceEmbeddingPlan,
  ReferenceEmbeddingCandidate,
  ReferenceKind,
  References,
  EmbeddedInfo,
  EmbeddedKind,
  WhitespacePolicy
} from './processing.js'
