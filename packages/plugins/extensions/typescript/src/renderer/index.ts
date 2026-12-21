import { renderAttributes } from '@traq-flavored-markdown/core/html'
import {
  type Node,
  type RenderContext,
  type RenderHandlers
} from '@traq-flavored-markdown/core/renderer'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-extensions/nodes'

export interface ExtensionsHtmlOptions {
  /** Return trusted HTML; absent adapters preserve escaped source. */
  math?(tex: string, displayMode: boolean): string
}

function table(node: Node, ctx: RenderContext) {
  return (
    '<table>\n' +
    ctx.renderChildren(rows => {
      const head = rows.filter(({ node }) => node.kind === names.HeaderRow)
      const body = rows.filter(({ node }) => node.kind === names.Row)

      return (
        '<thead>\n' +
        head.map(row => row.html).join('') +
        '</thead>\n' +
        (body.length
          ? '<tbody>\n' + body.map(row => row.html).join('') + '</tbody>\n'
          : '')
      )
    }) +
    '</table>\n'
  )
}

export function createHtmlPlugin({ math }: ExtensionsHtmlOptions = {}) {
  return (handlers: RenderHandlers) => {
    handlers.add(
      definitions.Mark,
      (n, ctx) => '<mark>' + ctx.renderChildren() + '</mark>'
    )

    handlers.add(
      definitions.Strikethrough,
      (n, ctx) => '<s>' + ctx.renderChildren() + '</s>'
    )

    handlers.add(definitions.Table, table)

    for (const definition of [definitions.Row, definitions.HeaderRow]) {
      handlers.add(
        definition,
        (_node, ctx) => '<tr>\n' + ctx.renderChildren() + '</tr>\n'
      )
    }

    handlers.add(definitions.Cell, (node, ctx) => {
      const row =
        ctx.parent(definitions.Row) ?? ctx.parent(definitions.HeaderRow)
      const table = ctx.parent(definitions.Table, 2)
      if (!row) throw new TypeError('Expected table row parent')
      if (!table) throw new TypeError('Expected table ancestor')

      const tag = row.kind === names.HeaderRow ? 'th' : 'td'
      const alignment = table.data.alignments[ctx.index]

      const attrs = alignment
        ? renderAttributes([['style', 'text-align:' + alignment]])
        : ''

      return '<' + tag + attrs + '>' + ctx.renderChildren() + '</' + tag + '>\n'
    })

    handlers.add(definitions.InlineMath, (node, ctx) =>
      math ? math(node.data.tex, false) : ctx.fallback(node)
    )

    handlers.add(definitions.BlockMath, (node, ctx) =>
      math ? math(node.data.tex, true) : ctx.fallback(node)
    )
  }
}
