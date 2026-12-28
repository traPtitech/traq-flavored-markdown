import type {
  SyntaxDocument as CoreSyntaxDocument,
  NodeVariant,
  SourceSyntax,
  SyntaxMarker
} from '@traq-flavored-markdown/core'

export type {
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind
} from '@traq-flavored-markdown/core'

export type SyntaxDocument<V extends NodeVariant = NodeVariant> =
  CoreSyntaxDocument<V, SourceSyntax, SyntaxMarker>
