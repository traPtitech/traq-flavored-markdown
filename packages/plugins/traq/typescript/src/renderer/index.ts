import {
  validateLink as defaultPolicy,
  escapeHtml
} from '@traq-flavored-markdown/core/html'
import type { RenderHandlers } from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-traq/nodes'

import { renderReference } from './reference.js'
import { stampRenderer } from './stamp.js'
import type { TraqHtmlOptions } from './types.js'

export type {
  TraqHtmlOptions,
  ReferenceResolver,
  ResolvedReference,
  StampResolver,
  ResolvedStamp,
  NamedStamp
} from './types.js'

export function createHtmlPlugin({
  resolveReference,
  resolveStamp,
  validateStampImage,
  xhtmlOut = false,
  validateLink = defaultPolicy,
  linkAttributes = {}
}: TraqHtmlOptions = {}) {
  return (handlers: RenderHandlers) => {
    handlers.add(definitions.Reference, (node, ctx) =>
      renderReference(
        node,
        resolveReference,
        ctx.insideLink ? () => false : validateLink,
        linkAttributes
      )
    )

    handlers.add(
      definitions.Spoiler,
      (n, ctx) => '<span class="spoiler">' + ctx.renderChildren() + '</span>'
    )

    handlers.add(definitions.BlankLine, () =>
      xhtmlOut ? '<br />\n' : '<br>\n'
    )

    handlers.add(definitions.Embedding, node => escapeHtml(node.data.literal))

    const stamp = stampRenderer({
      ...(resolveStamp ? { resolveStamp } : {}),
      ...(validateStampImage ? { validateStampImage } : {})
    })

    handlers.add(definitions.Stamp, node => stamp(node.data))
  }
}
