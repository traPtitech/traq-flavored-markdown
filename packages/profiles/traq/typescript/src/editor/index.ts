import type { HtmlRenderer } from '@traq-flavored-markdown/core/renderer'
import type { Parser } from '@traq-flavored-markdown/sdk'
import {
  type MarkdownServices,
  createEditingAnalyzer
} from '@traq-flavored-markdown/sdk/editor'

import { type NodeVariant, names } from '../nodes.js'
import { describeSource } from './source.js'

export { describeSource, isLiteralSource } from './source.js'
export type { MarkdownServices } from '@traq-flavored-markdown/sdk/editor'

/** The host owns both services and can share them across editor instances. */
export function createMarkdownServices({
  parser,
  renderer
}: {
  parser: Pick<Parser<NodeVariant>, 'parseWithSyntax'>
  renderer: HtmlRenderer
}): MarkdownServices {
  return Object.freeze({
    analyze: (source: string) =>
      describeSource(analyzeForEditing(parser.parseWithSyntax(source))),
    render: (document, node) => renderer.render(document, { roots: [node] })
  } satisfies MarkdownServices)
}

export const analyzeForEditing = createEditingAnalyzer<NodeVariant>({
  role(node) {
    switch (node.kind) {
      case names.Blockquote:
        return 'quote'
      case names.ListItem:
        return 'list'
      case names.CodeBlock:
      case names.BlockMath:
        return 'literal'
    }
  },
  quotePrefix: '> ',
  listMarkers(marker) {
    const ordered = /^(\d+)([.)])$/.exec(marker)
    if (!ordered) return { next: marker, child: marker }

    return {
      next: `${Math.min(999999999, Number(ordered[1]) + 1)}${ordered[2]}`,
      child: `1${ordered[2]}`
    }
  }
})
