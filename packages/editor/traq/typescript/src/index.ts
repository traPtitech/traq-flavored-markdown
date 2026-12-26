import type { HtmlRenderer } from '@traq-flavored-markdown/core/renderer'
import {
  type MarkdownServices,
  type MountablePreview,
  type SyntaxDocument,
  createEditingAnalyzer
} from '@traq-flavored-markdown/editor-core'
import {
  type NodeVariant,
  names
} from '@traq-flavored-markdown/profile-traq/nodes'

import type { PreviewPlugin } from './preview.js'
import { createSourceDescription, describeSource } from './source.js'

export {
  type Preview,
  type PreviewHandlers,
  type PreviewPlugin,
  definePreviewPlugin,
  preview
} from './preview.js'
export { describeSource, isLiteralSource } from './source.js'
export { createTraqReferences } from './references.js'
export type { MarkdownServices } from '@traq-flavored-markdown/editor-core'

/** The host owns both services and can share them across editor instances. */
export function createMarkdownServices<Host>({
  parser,
  renderer,
  plugins
}: {
  parser: { parse(source: string): SyntaxDocument<NodeVariant> }
  renderer: HtmlRenderer<MountablePreview<Host>>
  plugins?: readonly PreviewPlugin[]
}): MarkdownServices<Host> {
  const describe = plugins?.length
    ? createSourceDescription(plugins)
    : describeSource

  return Object.freeze({
    analyze: (source: string) =>
      describe(analyzeForEditing(parser.parse(source))),
    render: (document, node) => renderer.render(document, { roots: [node] })
  } satisfies MarkdownServices<Host>)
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
