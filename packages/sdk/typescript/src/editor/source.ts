import type { ReadonlyNode } from '@traq-flavored-markdown/core'

import type { ParsedDocument } from '../runtime/types.js'
import type { EditorLine, EditorRange } from './index.js'

type SourceNodeBase = {
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorRange[]
  readonly node: ReadonlyNode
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
          | 'image'
          | 'stamp'
          | 'rule'
          | 'list-marker'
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
