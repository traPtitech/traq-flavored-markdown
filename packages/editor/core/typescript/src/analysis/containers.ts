import type { Node, NodeVariant } from '@traq-flavored-markdown/core'

import type {
  EditingSyntax,
  EditorContainer,
  EditorMarker,
  EditorPrefix
} from '../analysis.js'
import type { EditorRange } from '../coordinates.js'
import type { SyntaxDocument } from '../syntax.js'
import { type MutableLine, lineIndexAt } from './lines.js'

export function recordContainers<V extends NodeVariant>(
  document: SyntaxDocument<V>,
  syntax: EditingSyntax<V>,
  lines: MutableLine[],
  node: Node<V>,
  span: EditorRange,
  markers: readonly EditorMarker[],
  end: number
) {
  const source = document.source
  const role = syntax.role(node)
  if (!role) return

  const isQuote = role === 'quote'
  const isList = role === 'list'
  const literal = role === 'literal'

  const byLine = new Map<number, EditorPrefix>()
  let first: EditorPrefix | undefined

  for (const marker of markers) {
    const start = marker.ranges[0]
    if (marker.kind !== 'prefix' || !start) continue

    first ??= marker
    byLine.set(lineIndexAt(lines, start.from), marker)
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

  const continuation = isQuote ? text || syntax.quotePrefix : ' '.repeat(width)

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

  for (
    let index = lineIndexAt(lines, span.from);
    index < lines.length;
    index++
  ) {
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
