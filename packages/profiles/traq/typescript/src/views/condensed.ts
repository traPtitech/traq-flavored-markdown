import { escapeHtml, renderAttributes } from '@traq-flavored-markdown/core/html'
import type { RenderHandlers } from '@traq-flavored-markdown/core/renderer'

import { definitions } from '../nodes.js'
import type { ResolvedOptions } from '../profile/options.js'

function configureCommonCondensed(
  common: RenderHandlers,
  options: Pick<ResolvedOptions, 'labels' | 'links'>
) {
  const defaultImageLabel = escapeHtml(options.labels.image)

  for (const definition of [definitions.Softbreak, definitions.Hardbreak]) {
    common.replace(definition, () => ' ')
  }

  common.replace(definitions.Paragraph, (n, ctx) => ctx.renderChildren())

  common.replace(
    definitions.Heading,
    (n, ctx) => '#'.repeat(n.data.level) + ' ' + ctx.renderChildren()
  )

  common.replace(
    definitions.Blockquote,
    (_n, ctx) => '> ' + ctx.renderChildren(' ')
  )

  common.replace(definitions.List, (_n, ctx) => ctx.renderChildren(' '))

  common.replace(definitions.ListItem, (n, ctx) => {
    const list = ctx.parent(definitions.List)
    if (!list) throw new TypeError('Expected list parent')

    const kind = list.data.kind

    const marker =
      kind.type === 'ordered'
        ? String(kind.start + ctx.index) +
          (kind.delimiter === 'period' ? '.' : ')')
        : kind.marker

    return marker + ' ' + ctx.renderChildren(' ')
  })

  common.replace(
    definitions.ThematicBreak,
    n => ' ' + escapeHtml(n.data.marker) + ' '
  )

  common.replace(
    definitions.CodeBlock,
    n => '<code>' + escapeHtml(n.data.literal) + '</code>'
  )

  common.replace(definitions.HtmlBlock, n => escapeHtml(n.data.literal))

  common.replace(definitions.Image, (n, ctx) => {
    if (
      !n.data.destination ||
      (!ctx.insideLink &&
        !options.links.condensedImage.validateLink(n.data.destination))
    ) {
      return ctx.renderChildren()
    }

    const label = ctx.renderChildren('', { insideLink: true })
    const content = label.trim() ? label : defaultImageLabel

    if (ctx.insideLink) return content

    const attributes: [string, string][] = [
      ['href', n.data.destination],
      ...Object.entries(options.links.condensedImage.linkAttributes)
    ]

    if (n.data.title !== null) attributes.push(['title', n.data.title])

    return (
      '<a' + renderAttributes(attributes) + ' data-is-image>' + content + '</a>'
    )
  })
}

function configureExtensionsCondensed(extensions: RenderHandlers) {
  extensions.replace(definitions.Table, (_n, ctx) => ctx.renderChildren(' '))

  for (const definition of [definitions.Row, definitions.HeaderRow]) {
    extensions.replace(definition, (_n, ctx) => ctx.renderChildren(' ') + ' |')
  }

  extensions.replace(definitions.Cell, (_n, ctx) => '| ' + ctx.renderChildren())
}

function configureTraqCondensed(traq: RenderHandlers) {
  traq.replace(definitions.BlankLine, () => ' ')
}

export function configureCondensed(
  handlers: RenderHandlers,
  options: Pick<ResolvedOptions, 'labels' | 'links'>
) {
  configureCommonCondensed(handlers, options)
  configureExtensionsCondensed(handlers)
  configureTraqCondensed(handlers)
}
