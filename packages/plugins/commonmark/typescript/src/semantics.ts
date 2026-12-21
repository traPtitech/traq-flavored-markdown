import type { Document, Node } from '@traq-flavored-markdown/core'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'

/** Plain label projection defined by CommonMark, independent of HTML serialization. */
export function imageLabelText(
  nodes: readonly Node[] = [],
  document: Document
): string {
  const collect = (children: readonly Node[] = []): string =>
    children
      .map(node => {
        if (document.matches(node, definitions.Text)) return node.data.value
        if (document.matches(node, definitions.HtmlInline)) {
          return node.data.literal
        }

        if (
          document.matches(node, definitions.Softbreak) ||
          document.matches(node, definitions.Hardbreak)
        ) {
          return '\n'
        }

        if (document.matches(node, definitions.InlineCode)) {
          return node.data.literal
        }

        return node.children.length
          ? collect(node.children)
          : document.source.slice(node.span)
      })
      .join('')

  return collect(nodes)
}

/** The parser already decoded Markdown escapes and entities in semantic info. */
export function codeLanguage(info: string): string {
  return info.trim().split(/\s+/, 1)[0] ?? ''
}
