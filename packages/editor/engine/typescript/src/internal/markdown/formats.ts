import type {
  Document,
  InlinePreviewEditing,
  SourceAnalysis as MarkdownSourceAnalysis,
  SourceNode as MarkdownSourceNode,
  Node
} from '@traq-flavored-markdown/editor-core'

import type { ProjectedRange } from '../../types.js'

type FormatBase = ProjectedRange & {
  readonly classSuffix: string
  readonly syntax: readonly ProjectedRange[]
  readonly content: ProjectedRange
  readonly contentRanges?: readonly ProjectedRange[]
}

export type MarkdownFormat = FormatBase &
  (
    | {
        readonly kind: 'text-style'
        readonly revealWhenActive?: boolean
        readonly replacement?: never
        readonly container?: never
      }
    | {
        readonly kind: 'literal' | 'source-only'
        readonly replacement?: never
        readonly container?: never
      }
    | {
        readonly kind: 'rendered'
        readonly block: boolean
        readonly editing?: InlinePreviewEditing

        readonly replacement: Readonly<{
          text: string
          document: Document
          node: Node
        }>

        readonly container?: never
      }
    | {
        readonly kind: 'container'
        readonly container: Readonly<{ quoteDepth: number; indent: number }>
        readonly replacement?: never
      }
    | {
        readonly kind: 'list-marker' | 'rule'
        readonly replacement?: never
        readonly container?: never
      }
  )

export const isMarkdownSourceOnly = (format: MarkdownFormat) =>
  format.kind === 'source-only'

const toFormat = (
  node: MarkdownSourceNode,
  analysis: MarkdownSourceAnalysis
): MarkdownFormat => {
  const { source, document } = analysis
  const {
    range: { from, to },
    markers: syntax
  } = node
  const first = node.content[0]
  const last = node.content.at(-1)
  const content = { from: first?.from ?? from, to: last?.to ?? from }

  const base = {
    from,
    to,
    content,
    syntax,
    ...(node.content.length > 1 ? { contentRanges: node.content } : {})
  }

  switch (node.kind) {
    case 'style':
      return {
        ...base,
        kind: 'text-style',
        revealWhenActive: node.revealWhenActive ?? false,
        classSuffix: node.className
      }

    case 'heading':
      return {
        ...base,
        kind: 'text-style',
        classSuffix: `h${node.level}`
      }

    case 'link':
      return { ...base, kind: 'text-style', classSuffix: 'link' }

    case 'literal':
      return { ...base, kind: 'literal', classSuffix: node.className }

    case 'source-only':
      return {
        ...base,
        content: { from, to },
        syntax: node.allowChildStyles ? [] : [{ from, to }],
        kind: 'source-only',
        classSuffix: node.className
      }

    case 'rendered-inline':
    case 'rendered-block':
      return {
        ...base,
        content: { from, to },
        syntax: node.kind === 'rendered-block' ? syntax : [{ from, to }],
        kind: 'rendered',
        block: node.kind === 'rendered-block',
        classSuffix:
          node.kind === 'rendered-block' ? 'rendered-block' : 'rendered',
        ...(node.kind === 'rendered-inline' && node.editing
          ? { editing: node.editing }
          : {}),
        replacement: {
          text: source.slice(from, to),
          document,
          node: node.node
        }
      }

    case 'container':
      return {
        ...base,
        kind: 'container',
        classSuffix: node.container.quoteDepth ? 'quote' : 'list-item',
        container: node.container
      }

    case 'list-marker':
      return {
        ...base,
        kind: 'list-marker',
        classSuffix: 'bullet'
      }

    case 'rule':
      return {
        ...base,
        content: { from, to },
        syntax: [{ from, to }],
        kind: 'rule',
        classSuffix: 'rule'
      }
  }
}

const mergeSyntaxRanges = (ranges: MarkdownFormat['content'][]) => {
  const merged: { from: number; to: number }[] = []

  for (const range of ranges.sort((a, b) => a.from - b.from)) {
    const previous = merged.at(-1)

    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to)
    } else {
      merged.push({ ...range })
    }
  }

  return merged
}

export type RenderedFormat = Extract<MarkdownFormat, { kind: 'rendered' }>

export interface MarkdownLayout {
  readonly formats: readonly MarkdownFormat[]
  readonly replacements: readonly RenderedFormat[]
  readonly syntax: readonly ProjectedRange[]
}

const layouts = new WeakMap<MarkdownSourceAnalysis, MarkdownLayout>()

/** Formatting and outermost-first replacement order depend only on the analysis. */
export function markdownLayout(
  analysis: MarkdownSourceAnalysis
): MarkdownLayout {
  const cached = layouts.get(analysis)
  if (cached) return cached

  const formats = analysis.nodes.map(node => toFormat(node, analysis))
  const layout = {
    formats,
    replacements: formats
      .filter(format => format.kind === 'rendered')
      .sort((a, b) => a.from - b.from || b.to - a.to),
    syntax: mergeSyntaxRanges(formats.flatMap(format => format.syntax))
  }

  layouts.set(analysis, layout)
  return layout
}
