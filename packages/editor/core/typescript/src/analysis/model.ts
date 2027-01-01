import type { Document, Node, NodeVariant } from '@traq-flavored-markdown/core'

import type { EditorRange } from '../coordinates.js'
import type { SyntaxMarker } from '../syntax.js'

export type EditorPrefix = {
  readonly kind: 'prefix'
  readonly ranges: readonly EditorRange[]
  readonly columns: number
  readonly text: string
}

export type EditorMarker =
  | EditorPrefix
  | {
      readonly kind: Exclude<SyntaxMarker['kind'], 'prefix'>
      readonly ranges: readonly EditorRange[]
    }

export interface EditorDisplay {
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorRange[]
}

export interface EditorNode<V extends NodeVariant = NodeVariant> {
  readonly node: Node<V>
  /** The entire AST span, including any outer prefixes between its boundaries. */
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorMarker[]
  /** Decoration ranges within the node's own lines. */
  readonly display: EditorDisplay
}

type EditorContainerBase = {
  readonly node: Node<NodeVariant>
  readonly prefix?: EditorPrefix
  readonly continuation: string
}

export type EditorContainer = EditorContainerBase &
  (
    | { readonly kind: 'quote'; readonly marker?: never; readonly list?: never }
    | {
        readonly kind: 'list'
        /** The authored list symbol, distinct from indentation and continuation prefixes. */
        readonly marker?: EditorMarker
        readonly list?: Readonly<{
          marker: string
          next: string
          child: string
          leading: string
          spacing: string
        }>
      }
  )

export interface EditorLine extends EditorRange {
  readonly contentFrom: number
  readonly containers: readonly EditorContainer[]
  readonly quoteDepth: number
  readonly indent: number
  readonly literal: boolean
}

export interface EditorAnalysis<V extends NodeVariant = NodeVariant> {
  readonly document: Document<V>
  readonly nodes: readonly EditorNode<V>[]
  readonly lines: readonly EditorLine[]
  readonly detached: readonly EditorMarker[]
}

export interface EditingSyntax<V extends NodeVariant = NodeVariant> {
  role(node: Node<V>): 'quote' | 'list' | 'literal' | undefined
  quotePrefix: string
  listMarkers(marker: string): { next: string; child: string }
}
