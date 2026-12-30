import type { Document, Node } from '@traq-flavored-markdown/core'

import type { EditorDisplay, EditorLine } from './analysis/model.js'

type SourceNodeBase = EditorDisplay & {
  readonly node: Node
}

export interface InlinePreviewEditing {
  /** Reveal source on arrival by arrow key, or on the next move from the boundary. */
  readonly revealOnArrow?: 'on-arrival' | 'from-boundary'
  /** Reveal source first or delete the preceding grapheme when Backspace starts at the end. */
  readonly deleteBackward?: 'reveal-source' | 'delete-grapheme'
}

export type SourcePreview =
  | {
      readonly kind: 'rendered-inline'
      readonly editing?: InlinePreviewEditing
    }
  | { readonly kind: 'rendered-block' }
  | {
      readonly kind: 'style'
      readonly className: string
      readonly revealWhenActive?: boolean
    }

/** Editor presentation roles selected by the application's source analyzer. */
export type SourceNode = SourceNodeBase &
  (
    | { readonly kind: 'literal'; readonly className: string }
    | {
        readonly kind: 'source-only'
        readonly className: string
        readonly allowChildStyles?: boolean
      }
    | { readonly kind: 'rule' | 'list-marker' }
    | SourcePreview
    | { readonly kind: 'heading'; readonly level: number }
    | { readonly kind: 'link'; readonly href: string }
    | {
        readonly kind: 'container'
        readonly container: Readonly<{ quoteDepth: number; indent: number }>
      }
  )

export type SourceAnalysis = Readonly<{
  source: string
  document: Document
  lines: readonly EditorLine[]
  nodes: readonly SourceNode[]
}>

export interface MountablePreview<Host> {
  /** Equal keys allow reuse of both the markup and its mounted behavior. */
  readonly key?: string
  mount(host: Host): { dispose(): void }
}

/** Borrowed services for source-aware editors and mountable previews. */
export interface MarkdownServices<Host> {
  analyze(source: string): SourceAnalysis
  render(document: Document, node: Node): MountablePreview<Host>
}
