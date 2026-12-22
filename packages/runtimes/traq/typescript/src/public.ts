import type {
  Document as CoreDocument,
  Node as CoreNode
} from '@traq-flavored-markdown/core'
import type { NodeVariant } from '@traq-flavored-markdown/profile-traq/nodes'
import type { Parser as SdkParser } from '@traq-flavored-markdown/sdk'

export { grammarOf, v1 } from '@traq-flavored-markdown/profile-traq'
export {
  Grammar,
  type Plugin,
  MarkdownError,
  type MarkdownErrorCode
} from '@traq-flavored-markdown/sdk'
export { SourceText, type Span } from '@traq-flavored-markdown/core'

export type { NodeVariant }
export type Document = CoreDocument<NodeVariant>
export type Node = CoreNode<NodeVariant>
export type Parser = SdkParser<NodeVariant>
export type { BundledRuntime as Runtime } from './bundled.js'
export {
  mentionsUser,
  planReferenceEmbedding,
  unembedReferences
} from './processing.js'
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
