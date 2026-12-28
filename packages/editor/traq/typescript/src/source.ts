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

import { type PreviewPlugin, configurePreviews } from './preview.js'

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
  select: ReturnType<typeof configurePreviews>
): SourceAnalysis {
  const { lines } = editing
  const source = editing.document.source.text
  const nodes: SourceNode[] = []

  for (const { node: native, display } of editing.nodes) {
    const base = { ...display, node: native }
    const presentation = select(native)

    if (presentation) {
      if (presentation.kind !== 'source') {
        nodes.push({ ...base, ...presentation })
      }
    } else {
      switch (native.kind) {
        case names.Heading:
          nodes.push({ ...base, kind: 'heading', level: native.data.level })
          break
        case names.Link:
          nodes.push({
            ...base,
            kind: 'link',
            href: native.data.destination.url
          })
          break
        case names.InlineCode:
          nodes.push({ ...base, kind: 'literal', className: 'code' })
          break
        case names.CodeBlock:
          nodes.push({ ...base, kind: 'literal', className: 'code-block' })
          break
        case names.InlineMath:
          nodes.push({ ...base, kind: 'source-only', className: 'math' })
          break
        case names.BlockMath:
          nodes.push({
            ...base,
            kind: 'source-only',
            className: 'math-block'
          })

          break
        case names.Table:
          nodes.push({
            ...base,
            kind: 'source-only',
            className: 'table',
            allowChildStyles: true
          })

          break
        case names.ThematicBreak:
          nodes.push({ ...base, kind: 'rule' })
          break
      }
    }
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
  const select = configurePreviews(plugins)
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
