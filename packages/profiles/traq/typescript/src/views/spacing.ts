import {
  type RenderHandlers,
  html
} from '@traq-flavored-markdown/core/renderer'

import type { definitions } from '../nodes.js'

/** Give empty quotes a visible line without adding synthetic syntax nodes. */
export function configureSpacing(
  common: RenderHandlers,
  definition: typeof definitions.Blockquote,
  xhtmlOut: boolean
) {
  common.replace(definition, (_node, context) => {
    const content = context.renderChildren(children =>
      children.length
        ? html.join(children.map(child => child.html))
        : html.fragment(html.voidElement('br', {}, xhtmlOut), '\n')
    )

    return html.fragment(context.element('blockquote', {}, '\n', content), '\n')
  })
}
