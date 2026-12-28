import type { Span } from './tree.js'

export type SyntaxMarkerKind =
  'open' | 'close' | 'prefix' | 'info' | 'separator' | 'definition'

export type SyntaxSpan = Readonly<Span>

export type SyntaxMarker = {
  readonly spans: readonly SyntaxSpan[]
} & (
  | { readonly kind: 'prefix'; readonly columns: number; readonly text: string }
  | {
      readonly kind: Exclude<SyntaxMarkerKind, 'prefix'>
      readonly columns?: never
      readonly text?: never
    }
)

export interface SourceSyntax {
  readonly content: readonly SyntaxSpan[]
  readonly markers: readonly SyntaxMarker[]
}
