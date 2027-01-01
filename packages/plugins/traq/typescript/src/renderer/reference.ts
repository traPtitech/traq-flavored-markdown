import { validateLink as defaultPolicy } from '@traq-flavored-markdown/core/html'
import {
  type HtmlContent,
  type RenderContext,
  html
} from '@traq-flavored-markdown/core/renderer'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'
import type { Reference } from '@traq-flavored-markdown/plugin-traq/nodes'

import type { TraqHtmlOptions } from './types.js'

export function referenceRenderer({
  resolveReference,
  validateLink = defaultPolicy,
  linkAttributes = {}
}: TraqHtmlOptions) {
  const attributes = html.mergeAttributes({}, linkAttributes)

  return (reference: Readonly<Reference>, ctx: RenderContext): HtmlContent => {
    const resolved = resolveReference?.(reference)
    assertSynchronous(resolved, 'Reference resolution must be synchronous')

    const label = resolved?.label ?? reference.label
    const href = resolved?.href

    if (!href || ctx.insideLink || !ctx.allowsUrl(validateLink, href)) {
      return label
    }

    const base = `message-${reference.type}-link`
    const className = resolved?.highlight ? `${base}-highlight ${base}` : base
    return ctx.element(
      'a',
      html.mergeAttributes({ href, class: className }, attributes),
      label
    )
  }
}
