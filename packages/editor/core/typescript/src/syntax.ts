import type {
  SyntaxDocument as CoreSyntaxDocument,
  NodeVariant,
  Span
} from '@traq-flavored-markdown/core'

export type SyntaxMarkerKind =
  'open' | 'close' | 'prefix' | 'info' | 'separator' | 'definition'

export interface SyntaxMarker {
  readonly kind: SyntaxMarkerKind
  readonly spans: readonly Readonly<Span>[]
  readonly columns?: number | null
  readonly text?: string | null
}

export interface SourceSyntax {
  readonly content: readonly Readonly<Span>[]
  readonly markers: readonly SyntaxMarker[]
}

export type SyntaxDocument<V extends NodeVariant = NodeVariant> =
  CoreSyntaxDocument<V, SourceSyntax, SyntaxMarker>
