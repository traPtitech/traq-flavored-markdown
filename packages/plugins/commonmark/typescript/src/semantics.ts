import type { Node } from '@traq-flavored-markdown/core'
import type { RenderContext } from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'

/** Plain label projection defined by CommonMark, independent of HTML serialization. */
export function imageLabelText(
  image: Node,
  {
    document,
    visibleChildren
  }: Pick<RenderContext, 'document' | 'visibleChildren'>
): string {
  const collect = (parent: Node): string => {
    const children = visibleChildren(parent)
    if (typeof children === 'string') return children

    return children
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
          ? collect(node)
          : document.source.slice(node.span)
      })
      .join('')
  }

  return collect(image)
}

/** The parser already decoded Markdown escapes and entities in semantic info. */
export function codeLanguage(info: string): string {
  return info.trim().split(/\s+/, 1)[0] ?? ''
}
