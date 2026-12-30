import {
  type RenderContext,
  type RenderHandlers,
  html
} from '@traq-flavored-markdown/core/renderer'
import {
  type Image,
  definitions
} from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { imageLabelText } from '../semantics.js'
import type { ResolvedOptions } from './options.js'

export type ImageLinkOptions = ResolvedOptions<
  'validateLink' | 'imageLinkLabel' | 'linkAttributes'
>
type InlineOptions = ImageLinkOptions &
  ResolvedOptions<'validateImage' | 'breaks' | 'rawHtml' | 'xhtmlOut'>

/** Link an image destination while preserving formatted labels inside existing links. */
export function renderImageLink(
  { destination, title }: Readonly<Image>,
  ctx: RenderContext,
  { validateLink, imageLinkLabel, linkAttributes }: ImageLinkOptions
) {
  if (
    !destination ||
    (!ctx.insideLink && !ctx.allowsUrl(validateLink, destination))
  ) {
    return ctx.renderChildren()
  }

  const label = ctx.renderChildren('', { insideLink: true })
  const content = html.isBlank(label) ? imageLinkLabel : label
  if (ctx.insideLink) return content

  return ctx.element(
    'a',
    html.mergeAttributes({ href: destination, title }, linkAttributes),
    content
  )
}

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
  const attributes = html.mergeAttributes({}, linkAttributes)
  const imageLink = { validateLink, imageLinkLabel, linkAttributes: attributes }

  const lineBreak = (ctx: RenderContext) =>
    html.fragment(ctx.voidElement('br', {}, xhtmlOut), '\n')

  handlers.add(definitions.Text, node => node.data.value)

  handlers.add(definitions.InlineCode, (node, ctx) =>
    ctx.element('code', {}, node.data.literal)
  )

  handlers.add(definitions.Softbreak, (_node, ctx) =>
    breaks ? lineBreak(ctx) : '\n'
  )

  handlers.add(definitions.Hardbreak, (_node, ctx) => lineBreak(ctx))

  handlers.add(definitions.Emphasis, (_node, ctx) =>
    ctx.element('em', {}, ctx.renderChildren())
  )

  handlers.add(definitions.Strong, (_node, ctx) =>
    ctx.element('strong', {}, ctx.renderChildren())
  )

  handlers.add(definitions.Link, (node, ctx) => {
    const { destination, title } = node.data
    if (ctx.insideLink || !ctx.allowsUrl(validateLink, destination.url)) {
      return ctx.renderChildren()
    }

    return ctx.element(
      'a',
      html.mergeAttributes({ href: destination.url, title }, attributes),
      ctx.renderChildren('', { insideLink: true })
    )
  })

  handlers.add(definitions.Image, (node, ctx) => {
    const { destination, title } = node.data
    if (!ctx.allowsUrl(validateImage, destination)) {
      return renderImageLink(node.data, ctx, imageLink)
    }

    const alt = imageLabelText(node, ctx)
    return ctx.voidElement('img', { src: destination, alt, title }, xhtmlOut)
  })

  handlers.add(definitions.HtmlInline, node =>
    rawHtml === 'passthrough' ? html.raw(node.data.literal) : node.data.literal
  )
}
