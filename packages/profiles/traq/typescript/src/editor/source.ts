import type { Node } from '@traq-flavored-markdown/core'
import type {
  EditorAnalysis,
  EditorNode,
  SourceAnalysis,
  SourceNode
} from '@traq-flavored-markdown/editor-core'

import { type NodeVariant, names } from '../nodes.js'
import { type PreviewPlugin, configurePreviews } from './preview.js'

export const isLiteralSource = (node: SourceNode) => isLiteralNode(node.node)

export const isLiteralNode = (node: Node) =>
  node.kind === names.InlineCode ||
  node.kind === names.CodeBlock ||
  node.kind === names.InlineMath ||
  node.kind === names.BlockMath

function geometry(entry: EditorNode<NodeVariant>, source: string) {
  const native = entry.node
  const block = [
    names.Heading,
    names.CodeBlock,
    names.BlockMath,
    names.Table,
    names.ThematicBreak
  ].some(kind => kind === native.kind)

  const range = { ...entry.range }

  if (block) {
    range.to -=
      /(?:\r\n|\r|\n)$/.exec(source.slice(range.from, range.to))?.[0].length ??
      0
  }

  const syntax = entry.markers
    .filter(marker => marker.kind !== 'info')
    .flatMap(marker => marker.ranges)
    .map(part => ({ from: part.from, to: Math.min(part.to, range.to) }))

  const empty = Math.min(
    range.to,
    entry.markers.find(marker => marker.kind === 'open')?.ranges.at(-1)?.to ??
      range.from
  )

  const content = entry.content.length
    ? entry.content.map(part => ({
        from: part.from,
        to: Math.min(part.to, range.to)
      }))
    : [{ from: empty, to: empty }]

  return { range, content, markers: syntax, node: native }
}

function appendContainers(nodes: SourceNode[], lines: EditorAnalysis['lines']) {
  for (const line of lines) {
    const first = line.containers[0]
    if (!first) continue

    nodes.push({
      kind: 'container',
      range: { from: line.from, to: line.to },
      node: first.node,
      content: [{ from: line.contentFrom, to: line.to }],
      markers: line.containers
        .filter(part => part.kind === 'quote')
        .flatMap(part => part.prefix?.ranges ?? []),
      container: { quoteDepth: line.quoteDepth, indent: line.indent }
    })

    for (const part of line.containers) {
      const markers =
        part.marker?.ranges.filter(
          range => line.from <= range.from && range.to <= line.to
        ) ?? []

      if (part.kind === 'list' && markers.length) {
        nodes.push({
          kind: 'list-marker',
          range: { from: line.from, to: line.to },
          content: markers,
          markers,
          node: part.node
        })
      }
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

  for (const entry of editing.nodes) {
    const native = entry.node

    const base = geometry(entry, source)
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
          nodes.push({ ...base, kind: 'code' })
          break
        case names.CodeBlock:
          nodes.push({ ...base, kind: 'code-block' })
          break
        case names.InlineMath:
          nodes.push({ ...base, kind: 'math' })
          break
        case names.BlockMath:
          nodes.push({
            ...base,
            kind: 'math-block'
          })

          break
        case names.Table:
          nodes.push({ ...base, kind: 'table' })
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
    nodes: Object.freeze(
      nodes.map(node =>
        Object.freeze({
          ...node,
          content: Object.freeze(
            node.content.map(range => Object.freeze(range))
          ),
          range: Object.freeze(node.range),
          markers: Object.freeze(
            node.markers.map(range => Object.freeze(range))
          ),
          ...(node.kind === 'container'
            ? { container: Object.freeze(node.container) }
            : {})
        })
      )
    )
  })
}

export function createSourceDescription(configure?: PreviewPlugin) {
  const select = configurePreviews(configure)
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
