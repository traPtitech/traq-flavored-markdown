import { escapeHtml, renderAttributes } from '@traq-flavored-markdown/core/html'
import type { RenderHandlers } from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { imageLabelText } from '../semantics.js'
import type { ResolvedOptions } from './options.js'

function titleAttribute(title: string | null) {
  return title === null ? '' : renderAttributes([['title', title]])
}

type InlineOptions = ResolvedOptions<
  | 'validateLink'
  | 'validateImage'
  | 'imageLinkLabel'
  | 'breaks'
  | 'rawHtml'
  | 'xhtmlOut'
  | 'linkAttributes'
>

export function registerInlineHandlers(
  handlers: RenderHandlers,
  {
    validateLink,
    validateImage,
    imageLinkLabel,
    breaks,
    rawHtml,
    xhtmlOut,
    linkAttributes
  }: InlineOptions
) {
  const linkAttrs = renderAttributes(Object.entries(linkAttributes))
  const defaultImageLabel = escapeHtml(imageLinkLabel)

  const link = (destination: string, title: string | null, content: string) =>
    '<a' +
    renderAttributes([['href', destination]]) +
    linkAttrs +
    titleAttribute(title) +
    '>' +
    content +
    '</a>'

  handlers.add(definitions.Text, n => escapeHtml(n.data.value))

  handlers.add(
    definitions.InlineCode,
    n => '<code>' + escapeHtml(n.data.literal) + '</code>'
  )

  handlers.add(definitions.Softbreak, () =>
    breaks ? (xhtmlOut ? '<br />\n' : '<br>\n') : '\n'
  )

  handlers.add(definitions.Hardbreak, () => (xhtmlOut ? '<br />\n' : '<br>\n'))

  handlers.add(
    definitions.Emphasis,
    (n, ctx) => '<em>' + ctx.renderChildren() + '</em>'
  )

  handlers.add(
    definitions.Strong,
    (n, ctx) => '<strong>' + ctx.renderChildren() + '</strong>'
  )

  handlers.add(definitions.Link, (n, ctx) => {
    if (ctx.insideLink || !validateLink(n.data.destination.url)) {
      return ctx.renderChildren()
    }

    return link(
      n.data.destination.url,
      n.data.title,
      ctx.renderChildren('', { insideLink: true })
    )
  })

  handlers.add(definitions.Image, (n, ctx) => {
    if (!validateImage(n.data.destination)) {
      if (
        !n.data.destination ||
        (!ctx.insideLink && !validateLink(n.data.destination))
      ) {
        return ctx.renderChildren()
      }

      const label = ctx.renderChildren('', { insideLink: true })
      const content = label.trim() ? label : defaultImageLabel

      return ctx.insideLink
        ? content
        : link(n.data.destination, n.data.title, content)
    }

    const label = imageLabelText(n.children, ctx.document)

    return (
      '<img' +
      renderAttributes([
        ['src', n.data.destination],
        ['alt', label]
      ]) +
      titleAttribute(n.data.title) +
      (xhtmlOut ? ' />' : '>')
    )
  })

  handlers.add(definitions.HtmlInline, n =>
    rawHtml === 'escape' ? escapeHtml(n.data.literal) : n.data.literal
  )
}
