import type { Document } from '@traq-flavored-markdown/core'
import { type Node, names } from '@traq-flavored-markdown/profile-traq/nodes'

import {
  type Preview,
  type PreviewPlugin,
  createPreviewOverride,
  preview
} from './preview.js'

const defaults = new Map<string, Preview>([
  [names.Strong, preview.mark({ className: 'strong' })],
  [names.Emphasis, preview.mark({ className: 'emphasis' })],
  [names.Strikethrough, preview.mark({ className: 'strike' })],
  [names.Mark, preview.mark({ className: 'highlight' })],
  [
    names.Spoiler,
    preview.mark({ className: 'spoiler', revealWhenActive: true })
  ],
  [names.Image, preview.inline()],
  [
    names.Stamp,
    preview.inline({
      revealOnArrow: 'from-boundary',
      deleteBackward: 'delete-grapheme'
    })
  ]
])

function defaultPresentation(node: Node) {
  switch (node.kind) {
    case names.Heading:
      return { kind: 'heading', level: node.data.level } as const
    case names.Link:
      return { kind: 'link', href: node.data.destination.url } as const
    case names.InlineCode:
      return { kind: 'literal', className: 'code' } as const
    case names.CodeBlock:
      return { kind: 'literal', className: 'code-block' } as const
    case names.InlineMath:
      return { kind: 'source-only', className: 'math' } as const
    case names.BlockMath:
      return { kind: 'source-only', className: 'math-block' } as const
    case names.Table:
      return {
        kind: 'source-only',
        className: 'table',
        allowChildStyles: true
      } as const
    case names.ThematicBreak:
      return { kind: 'rule' } as const
    default:
      return defaults.get(node.kind)
  }
}

export function createPresentationSelector(plugins?: readonly PreviewPlugin[]) {
  const override = createPreviewOverride(plugins)
  return (document: Document, node: Node) =>
    override(document, node) ?? defaultPresentation(node)
}
