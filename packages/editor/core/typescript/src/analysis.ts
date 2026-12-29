import type { Document, Node, NodeVariant } from '@traq-flavored-markdown/core'
import { assertSyntaxMarker } from '@traq-flavored-markdown/core/validation'

import { recordContainers } from './analysis/containers.js'
import { displayRanges } from './analysis/display.js'
import { indexLines, lineIndexAt } from './analysis/lines.js'
import type { EditorRange } from './coordinates.js'
import type { SyntaxDocument, SyntaxMarker } from './syntax.js'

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

/** Project source facts using the application's container and literal roles. */
export function createEditingAnalyzer<V extends NodeVariant>(
  syntax: EditingSyntax<V>
) {
  const analyses = new WeakMap<SyntaxDocument<V>, EditorAnalysis<V>>()

  return function analyzeForEditing(
    document: SyntaxDocument<V>
  ): EditorAnalysis<V> {
    const cached = analyses.get(document)
    if (cached) return cached

    const result = analyze(document, syntax)
    analyses.set(document, result)
    return result
  }
}

function analyze<V extends NodeVariant>(
  document: SyntaxDocument<V>,
  syntax: EditingSyntax<V>
): EditorAnalysis<V> {
  const source = document.source

  const range = (span: Readonly<{ start: number; end: number }>): EditorRange =>
    Object.freeze(source.utf16Range(span))

  const marker = (value: SyntaxMarker): EditorMarker => {
    assertSyntaxMarker(value, source.byteLength)
    const ranges = Object.freeze(Array.from(value.spans, range))

    if (value.kind === 'prefix') {
      const { columns, text } = value
      return Object.freeze({ kind: value.kind, ranges, columns, text })
    }

    return Object.freeze({ kind: value.kind, ranges })
  }

  const lines = indexLines(source.text)
  const nodes: EditorNode<V>[] = []

  for (const node of document.walk()) {
    const facts = document.syntaxFor(node)
    if (!facts) continue

    const span = range(node.span)
    const content = Object.freeze(facts.content.map(range))
    const markers = Object.freeze(facts.markers.map(marker))
    const lastIndex = lineIndexAt(lines, span.to)
    const last = lines[lastIndex]!

    // Parents have already recorded their prefixes. A sparse node such as a
    // table may own whole lines beyond its last marker through its children.
    const endsInPrefix =
      span.from < last.from &&
      last.from < span.to &&
      span.to <= last.contentFrom &&
      !content.some(part => part.to > last.from) &&
      !markers.some(marker => marker.ranges.some(part => part.to > last.from))

    const end = endsInPrefix ? last.from : span.to
    const display =
      end === last.from && span.from < end
        ? Object.freeze({
            from: span.from,
            to: Math.max(span.from, lines[lastIndex - 1]!.to)
          })
        : span

    nodes.push(
      Object.freeze({
        node,
        range: span,
        content,
        markers,
        display: displayRanges(display, content, markers)
      })
    )

    recordContainers(document, syntax, lines, node, span, markers, end)
  }

  return Object.freeze({
    document,
    nodes: Object.freeze(nodes),
    lines: Object.freeze(
      lines.map(line =>
        Object.freeze({ ...line, containers: Object.freeze(line.containers) })
      )
    ),
    detached: Object.freeze(document.detachedMarkers.map(marker))
  })
}
