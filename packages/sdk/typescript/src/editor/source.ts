import type { ReadonlyNode } from '@traq-flavored-markdown/core'

import type { ParsedDocument } from '../runtime/types.js'
import type { EditorLine, EditorRange } from './index.js'

type SourceNodeBase = {
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorRange[]
  readonly node: ReadonlyNode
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
  document: ParsedDocument
  lines: readonly EditorLine[]
  nodes: readonly SourceNode[]
}>
