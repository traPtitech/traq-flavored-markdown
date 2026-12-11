import type { DeepReadonly, ReadonlyNode } from '@traq-flavored-markdown/core'
import { names as common } from '@traq-flavored-markdown/plugin-commonmark/nodes'
import { names as extensions } from '@traq-flavored-markdown/plugin-extensions/nodes'

import type { NodeVariant } from '../generated/nodes.js'
import type { SyntaxMarker } from '../generated/processing.js'
import type { ParsedSyntax } from '../runtime/syntax.js'
import type { ParsedDocument } from '../runtime/types.js'

/** Half-open offsets in the original JavaScript string, measured in UTF-16. */
export interface EditorRange {
  readonly from: number
  readonly to: number
}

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

export interface EditorNode {
  readonly node: ReadonlyNode<NodeVariant>
  readonly range: EditorRange
  readonly content: readonly EditorRange[]
  readonly markers: readonly EditorMarker[]
}

type EditorContainerBase = {
  readonly node: ReadonlyNode<NodeVariant>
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

export interface EditorAnalysis {
  readonly document: ParsedDocument
  readonly nodes: readonly EditorNode[]
  readonly lines: readonly EditorLine[]
  readonly detached: readonly EditorMarker[]
}

const analyses = new WeakMap<ParsedSyntax, EditorAnalysis>()

/** Reuse parser decisions for editing; no Markdown is parsed in this adapter. */
export function analyzeForEditing(parsed: ParsedSyntax): EditorAnalysis {
  const cached = analyses.get(parsed)
  if (cached) return cached

  const { document } = parsed
  const source = document.source

  const range = (span: Readonly<{ start: number; end: number }>): EditorRange =>
    Object.freeze({
      from: source.utf16Offset(span.start),
      to: source.utf16Offset(span.end)
    })

  const marker = (value: DeepReadonly<SyntaxMarker>): EditorMarker => {
    const ranges = Object.freeze(value.spans.map(range))

    if (value.kind === 'prefix') {
      const { columns, text } = value
      if (typeof columns !== 'number' || typeof text !== 'string') {
        throw new TypeError('Invalid prefix marker')
      }

      return Object.freeze({ kind: value.kind, ranges, columns, text })
    }

    return Object.freeze({ kind: value.kind, ranges })
  }

  const nodes: EditorNode[] = []

  for (const node of document.walk()) {
    const facts = parsed.syntaxFor(node).source
    if (!facts) continue

    nodes.push(
      Object.freeze({
        node,
        range: range(node.span),
        content: Object.freeze(facts.content.map(range)),
        markers: Object.freeze(facts.markers.map(marker))
      })
    )
  }

  type Line = {
    from: number
    to: number
    contentFrom: number
    containers: EditorContainer[]
    quoteDepth: number
    indent: number
    literal: boolean
  }

  const lines: Line[] = []
  let from = 0

  for (const match of source.text.matchAll(/\r\n|\r|\n/g)) {
    lines.push({
      from,
      to: match.index,
      contentFrom: from,
      containers: [],
      quoteDepth: 0,
      indent: 0,
      literal: false
    })

    from = match.index + match[0].length
  }

  lines.push({
    from,
    to: source.text.length,
    contentFrom: from,
    containers: [],
    quoteDepth: 0,
    indent: 0,
    literal: false
  })

  const lineAt = (position: number) => {
    let lo = 0
    let hi = lines.length

    while (lo + 1 < hi) {
      const middle = (lo + hi) >>> 1

      const line = lines[middle]
      if (!line) throw new Error('Invalid editor line index')

      if (line.from <= position) {
        lo = middle
      } else {
        hi = middle
      }
    }

    return lo
  }

  const endOf = (entry: EditorNode) => {
    const end = entry.range.to
    const last = lines[lineAt(end)]
    if (!last) return end
    // Legacy AST envelopes may end after the next outer-container prefix.
    let useful = entry.range.from

    for (const part of entry.content) useful = Math.max(useful, part.to)

    for (const marker of entry.markers) {
      for (const part of marker.ranges) useful = Math.max(useful, part.to)
    }

    return useful <= last.from && last.from < end && end <= last.to
      ? last.from
      : end
  }

  for (const entry of nodes) {
    const kind = entry.node.kind
    const isQuote = kind === common.Blockquote
    const isList = kind === common.ListItem
    const literal = kind === common.CodeBlock || kind === extensions.BlockMath
    if (!isQuote && !isList && !literal) continue

    const byLine = new Map<number, EditorPrefix>()
    let first: EditorPrefix | undefined

    for (const marker of entry.markers) {
      const start = marker.ranges[0]
      if (marker.kind !== 'prefix' || !start) continue

      first ??= marker
      byLine.set(lineAt(start.from), marker)
    }

    const { text, columns } = first ?? { text: '', columns: 0 }
    const opening = entry.markers.find(m => m.kind === 'open')

    const symbol =
      isList && opening
        ? opening.ranges.map(r => source.text.slice(r.from, r.to)).join('')
        : ''

    const leadingLength = symbol ? text.indexOf(symbol) : -1

    const list =
      leadingLength < 0
        ? undefined
        : Object.freeze({
            marker: symbol,
            leading: text.slice(0, leadingLength),
            spacing: text.slice(leadingLength + symbol.length) || ' '
          })

    const width = columns + (list && text.endsWith(symbol) ? 1 : 0)

    const continuation = isQuote ? text || '> ' : ' '.repeat(width)
    const end = endOf(entry)

    // An unclosed root fence includes the EOF line, even when the block line
    // index omitted its empty or whitespace-only tail. Container prefixes are
    // still required to continue a fence inside a quote or list item.
    const openAtEof =
      literal &&
      opening !== undefined &&
      !entry.markers.some(m => m.kind === 'close') &&
      !document
        .location(entry.node)
        .ancestors.some(
          node =>
            node.kind === common.Blockquote || node.kind === common.ListItem
        ) &&
      /^[ \t\r\n]*$/.test(source.text.slice(end))

    for (let index = lineAt(entry.range.from); index < lines.length; index++) {
      const line = lines[index]
      if (!line || (line.from >= end && !openAtEof)) break

      if (literal) {
        line.literal = true
        continue
      }

      const prefix = byLine.get(index)

      const base = {
        node: entry.node,
        ...(prefix ? { prefix } : {}),
        continuation
      }

      const container: EditorContainer = isQuote
        ? { ...base, kind: 'quote' }
        : {
            ...base,
            kind: 'list',
            ...(opening ? { marker: opening } : {}),
            ...(list ? { list } : {})
          }

      line.containers.push(Object.freeze(container))

      if (prefix) {
        for (const part of prefix.ranges) {
          line.contentFrom = Math.max(line.contentFrom, part.to)
        }
      }

      if (isQuote) line.quoteDepth++

      line.indent += prefix ? Math.max(0, width - prefix.columns) : width
    }
  }

  const result = Object.freeze({
    document,
    nodes: Object.freeze(nodes),
    lines: Object.freeze(
      lines.map(line =>
        Object.freeze({ ...line, containers: Object.freeze(line.containers) })
      )
    ),
    detached: Object.freeze(parsed.syntax.detached.map(marker))
  })

  analyses.set(parsed, result)
  return result
}

export type { NodeSyntax, ParsedSyntax, SyntaxTree } from '../runtime/syntax.js'
export type {
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind
} from '../generated/processing.js'

export { describeSource, isLiteralSource } from './source.js'
export type { SourceAnalysis, SourceNode } from './source.js'
export type { IndentOptions } from './operations.js'
export { planLineBreak, planIndent } from './operations.js'
export type {
  TextEdit,
  EditPlan,
  ListCompletion,
  LineBreakOptions
} from './operations.js'
