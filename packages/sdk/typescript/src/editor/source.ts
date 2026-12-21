import type { Document, Node } from '@traq-flavored-markdown/core'

import type { EditorLine, EditorRange } from './index.js'

type SourceNodeBase = {
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorRange[]
  readonly node: Node
}

export interface InlinePreviewEditing {
  /** Reveal source on arrival by arrow key, or on the next move from the boundary. */
  readonly revealOnArrow?: 'on-arrival' | 'from-boundary'
  /** Reveal source first or delete the preceding grapheme when Backspace starts at the end. */
  readonly deleteBackward?: 'reveal-source' | 'delete-grapheme'
}

/** Editor presentation roles selected by the application's source analyzer. */
export type SourceNode = SourceNodeBase &
  (
    | {
        readonly kind:
          | 'code'
          | 'code-block'
          | 'math'
          | 'math-block'
          | 'table'
          | 'rule'
          | 'list-marker'
      }
    | {
        readonly kind: 'rendered-inline'
        readonly editing?: InlinePreviewEditing
      }
    | { readonly kind: 'heading'; readonly level: number }
    | {
        readonly kind: 'style'
        readonly style:
          'strong' | 'emphasis' | 'strike' | 'highlight' | 'spoiler'
      }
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

/** Borrowed services for source-aware editors and inline previews. */
export interface MarkdownServices {
  analyze(source: string): SourceAnalysis
  /** Return trusted HTML for a node belonging to this document. */
  render(document: Document, node: Node): string
}
