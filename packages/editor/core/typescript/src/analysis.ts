import type {
  DeepReadonly,
  Document,
  Node,
  NodeVariant
} from '@traq-flavored-markdown/core'
import type { SyntaxDocument, SyntaxMarker } from '@traq-flavored-markdown/sdk'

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

function displayRanges(
  range: EditorRange,
  content: readonly EditorRange[],
  markers: readonly EditorMarker[]
): EditorDisplay {
  const clip = (part: EditorRange) =>
    part.to <= range.to
      ? part
      : Object.freeze({ from: Math.min(part.from, range.to), to: range.to })

  const syntax = markers.flatMap(marker =>
    marker.kind === 'info' ? [] : marker.ranges.map(clip)
  )

  if (!content.length) {
    const opening = markers.find(marker => marker.kind === 'open')
    const empty = Math.min(range.to, opening?.ranges.at(-1)?.to ?? range.from)
    content = Object.freeze([Object.freeze({ from: empty, to: empty })])
  } else if (content.some(part => part.to > range.to)) {
    content = Object.freeze(content.map(clip))
  }

  return Object.freeze({ range, content, markers: Object.freeze(syntax) })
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

  const nodes: EditorNode<V>[] = []

  for (const node of document.walk()) {
    const facts = document.syntaxFor(node)
    if (!facts) continue

    const span = range(node.span)
    const content = Object.freeze(facts.content.map(range))
    const markers = Object.freeze(facts.markers.map(marker))
    const lastIndex = lineAt(span.to)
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

    const role = syntax.role(node)
    if (!role) continue

    const isQuote = role === 'quote'
    const isList = role === 'list'
    const literal = role === 'literal'

    const byLine = new Map<number, EditorPrefix>()
    let first: EditorPrefix | undefined

    for (const marker of markers) {
      const start = marker.ranges[0]
      if (marker.kind !== 'prefix' || !start) continue

      first ??= marker
      byLine.set(lineAt(start.from), marker)
    }

    const { text, columns } = first ?? { text: '', columns: 0 }
    const opening = markers.find(m => m.kind === 'open')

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
            ...syntax.listMarkers(symbol),
            leading: text.slice(0, leadingLength),
            spacing: text.slice(leadingLength + symbol.length) || ' '
          })

    const width = columns + (list && text.endsWith(symbol) ? 1 : 0)

    const continuation = isQuote
      ? text || syntax.quotePrefix
      : ' '.repeat(width)

    // An unclosed root fence includes the EOF line, even when the block line
    // index omitted its empty or whitespace-only tail. Container prefixes are
    // still required to continue a fence inside a quote or list item.
    const openAtEof =
      literal &&
      opening !== undefined &&
      !markers.some(m => m.kind === 'close') &&
      !document.location(node).ancestors.some(ancestor => {
        const role = syntax.role(ancestor)
        return role === 'quote' || role === 'list'
      }) &&
      /^[ \t\r\n]*$/.test(source.text.slice(end))

    for (let index = lineAt(span.from); index < lines.length; index++) {
      const line = lines[index]
      if (!line || (line.from >= end && !openAtEof)) break

      if (literal) {
        line.literal = true
        continue
      }

      const prefix = byLine.get(index)

      const base = {
        node,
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
