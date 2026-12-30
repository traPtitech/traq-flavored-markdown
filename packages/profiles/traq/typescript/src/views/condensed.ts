import {
  type RenderHandlers,
  html
} from '@traq-flavored-markdown/core/renderer'

import { definitions } from '../nodes.js'
import type { ResolvedOptions } from '../profile/options.js'

function configureCommonCondensed(
  common: RenderHandlers,
  options: Pick<ResolvedOptions, 'labels' | 'links'>
) {
  const defaultImageLabel = options.labels.image

  for (const definition of [definitions.Softbreak, definitions.Hardbreak]) {
    common.replace(definition, () => ' ')
  }

  common.replace(definitions.Paragraph, (n, ctx) => ctx.renderChildren())

  common.replace(definitions.Heading, (n, ctx) =>
    html.fragment('#'.repeat(n.data.level), ' ', ctx.renderChildren())
  )

  common.replace(definitions.Blockquote, (_n, ctx) =>
    html.fragment('> ', ctx.renderChildren(' '))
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

    return html.fragment(marker, ' ', ctx.renderChildren(' '))
  })

  common.replace(definitions.ThematicBreak, n => ' ' + n.data.marker + ' ')

  common.replace(definitions.CodeBlock, (n, ctx) =>
    ctx.element('code', {}, n.data.literal)
  )

  common.replace(definitions.HtmlBlock, n => n.data.literal)

  common.replace(definitions.Image, (n, ctx) => {
    if (
      !n.data.destination ||
      (!ctx.insideLink &&
        !ctx.allowsUrl(
          options.links.condensedImage.validateLink,
          n.data.destination
        ))
    ) {
      return ctx.renderChildren()
    }

    const label = ctx.renderChildren('', { insideLink: true })
    const content = html.isBlank(label) ? defaultImageLabel : label

    if (ctx.insideLink) return content

    return ctx.element(
      'a',
      {
        href: n.data.destination,
        ...options.links.condensedImage.linkAttributes,
        title: n.data.title,
        'data-is-image': true
      },
      content
    )
  })
}

function configureExtensionsCondensed(extensions: RenderHandlers) {
  extensions.replace(definitions.Table, (_n, ctx) => ctx.renderChildren(' '))

  for (const definition of [definitions.Row, definitions.HeaderRow]) {
    extensions.replace(definition, (_n, ctx) =>
      html.fragment(ctx.renderChildren(' '), ' |')
    )
  }

  extensions.replace(definitions.Cell, (_n, ctx) =>
    html.fragment('| ', ctx.renderChildren())
  )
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
