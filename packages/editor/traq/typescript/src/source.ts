import type { Node } from '@traq-flavored-markdown/core'
import type {
  EditorAnalysis,
  SourceAnalysis,
  SourceNode
} from '@traq-flavored-markdown/editor-core'
import {
  type NodeVariant,
  names
} from '@traq-flavored-markdown/profile-traq/nodes'

import { createPresentationSelector } from './presentation.js'
import type { PreviewPlugin } from './preview.js'

export const isLiteralSource = (node: SourceNode) => isLiteralNode(node.node)

export const isLiteralNode = (node: Node) =>
  node.kind === names.InlineCode ||
  node.kind === names.CodeBlock ||
  node.kind === names.InlineMath ||
  node.kind === names.BlockMath

function appendContainers(nodes: SourceNode[], lines: EditorAnalysis['lines']) {
  for (const line of lines) {
    const first = line.containers[0]
    if (!first) continue

    const range = Object.freeze({ from: line.from, to: line.to })
    const content = Object.freeze({ from: line.contentFrom, to: line.to })
    const markers = line.containers
      .filter(part => part.kind === 'quote')
      .flatMap(part => part.prefix?.ranges ?? [])

    nodes.push({
      kind: 'container',
      range,
      node: first.node,
      content: Object.freeze([content]),
      markers: Object.freeze(markers),
      container: Object.freeze({
        quoteDepth: line.quoteDepth,
        indent: line.indent
      })
    })

    for (const part of line.containers) {
      if (part.kind !== 'list' || !part.marker) continue

      const symbols = part.marker.ranges.filter(
        symbol => line.from <= symbol.from && symbol.to <= line.to
      )
      if (!symbols.length) continue

      const listMarker = Object.freeze(symbols)

      nodes.push({
        kind: 'list-marker',
        range,
        content: listMarker,
        markers: listMarker,
        node: part.node
      })
    }
  }
}

function describe(
  editing: EditorAnalysis<NodeVariant>,
  select: ReturnType<typeof createPresentationSelector>
): SourceAnalysis {
  const { lines } = editing
  const source = editing.document.source.text
  const nodes: SourceNode[] = []

  for (const { node, display } of editing.nodes) {
    const presentation = select(editing.document, node)
    if (!presentation || presentation.kind === 'source') continue

    nodes.push({ ...presentation, ...display, node })
  }

  // Inner styles precede their enclosing styles, in source order.
  nodes.sort((a, b) => a.range.to - b.range.to || b.range.from - a.range.from)

  appendContainers(nodes, lines)

  return Object.freeze({
    source,
    document: editing.document,
    lines,
    nodes: Object.freeze(nodes.map(node => Object.freeze(node)))
  })
}

export function createSourceDescription(plugins?: readonly PreviewPlugin[]) {
  const select = createPresentationSelector(plugins)
  const descriptions = new WeakMap<
    EditorAnalysis<NodeVariant>,
    SourceAnalysis
  >()

  return (editing: EditorAnalysis<NodeVariant>): SourceAnalysis => {
    const cached = descriptions.get(editing)
    if (cached) return cached

    const result = describe(editing, select)
    descriptions.set(editing, result)
    return result
  }
}

export const describeSource = createSourceDescription()
