import { defineRenderPlugin, html } from '@traq-flavored-markdown/core/renderer'

import { definitions } from '../nodes.js'

/** Give empty quotes a visible line without adding synthetic syntax nodes. */
export function createSpacingPlugin(xhtmlOut: boolean) {
  return defineRenderPlugin(handlers =>
    handlers.replace(definitions.Blockquote, (_node, context) => {
      const content = context.renderChildren(children =>
        children.length
          ? html.join(children.map(child => child.html))
          : html.fragment(html.voidElement('br', {}, xhtmlOut), '\n')
      )

      return html.fragment(
        context.element('blockquote', {}, '\n', content),
        '\n'
      )
    })
  )
}
