import {
  type HtmlContent,
  type Node,
  type RenderContext,
  type RenderPlugin,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-extensions/nodes'

export interface ExtensionsHtmlOptions {
  math?:
    | ((tex: string, displayMode: boolean, ctx: RenderContext) => HtmlContent)
    | undefined
}

function table(_node: Node, ctx: RenderContext) {
  const content = ctx.renderChildren(rows => {
    const head: HtmlContent[] = []
    const body: HtmlContent[] = []

    for (const row of rows) {
      if (row.node.kind === names.HeaderRow) head.push(row.html)
      if (row.node.kind === names.Row) body.push(row.html)
    }

    return html.fragment(
      html.element('thead', {}, '\n', html.join(head)),
      '\n',
      body.length
        ? html.fragment(html.element('tbody', {}, '\n', html.join(body)), '\n')
        : ''
    )
  })

  return html.fragment(ctx.element('table', {}, '\n', content), '\n')
}

export function createHtmlPlugin({
  math
}: ExtensionsHtmlOptions = {}): RenderPlugin {
  return defineRenderPlugin(handlers => {
    handlers.add(definitions.Mark, (_node, ctx) =>
      ctx.element('mark', {}, ctx.renderChildren())
    )

    handlers.add(definitions.Strikethrough, (_node, ctx) =>
      ctx.element('s', {}, ctx.renderChildren())
    )

    handlers.add(definitions.Table, table)

    for (const definition of [definitions.Row, definitions.HeaderRow]) {
      handlers.add(definition, (_node, ctx) =>
        html.fragment(ctx.element('tr', {}, '\n', ctx.renderChildren()), '\n')
      )
    }

    handlers.add(definitions.Cell, (_node, ctx) => {
      const row =
        ctx.parent(definitions.Row) ?? ctx.parent(definitions.HeaderRow)
      const table = ctx.parent(definitions.Table, 2)
      if (!row) throw new TypeError('Expected table row parent')
      if (!table) throw new TypeError('Expected table ancestor')

      const tag = row.kind === names.HeaderRow ? 'th' : 'td'
      const alignment = table.data.alignments[ctx.index]

      const attrs = { class: alignment ? 'tfm-align-' + alignment : undefined }
      return html.fragment(ctx.element(tag, attrs, ctx.renderChildren()), '\n')
    })

    handlers.add(definitions.InlineMath, (node, ctx) =>
      math ? math(node.data.tex, false, ctx) : ctx.fallback(node)
    )

    handlers.add(definitions.BlockMath, (node, ctx) =>
      math ? math(node.data.tex, true, ctx) : ctx.fallback(node)
    )
  })
}
