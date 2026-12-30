import {
  type RenderHandlers,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import { renderImageLink } from '@traq-flavored-markdown/plugin-commonmark/renderer'

import { definitions } from '../nodes.js'
import type { ResolvedOptions } from '../profile/options.js'

type CondensedOptions = Pick<ResolvedOptions, 'labels' | 'links'>

function registerLineBreaks(handlers: RenderHandlers) {
  for (const definition of [
    definitions.Softbreak,
    definitions.Hardbreak,
    definitions.BlankLine
  ]) {
    handlers.replace(definition, () => ' ')
  }
}

function registerBlocks(handlers: RenderHandlers) {
  handlers.replace(definitions.Paragraph, (_node, ctx) => ctx.renderChildren())

  handlers.replace(definitions.Heading, (node, ctx) =>
    html.fragment('#'.repeat(node.data.level), ' ', ctx.renderChildren())
  )

  handlers.replace(definitions.Blockquote, (_node, ctx) =>
    html.fragment('> ', ctx.renderChildren(' '))
  )

  handlers.replace(definitions.List, (_node, ctx) => ctx.renderChildren(' '))

  handlers.replace(definitions.ListItem, (_node, ctx) => {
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

  handlers.replace(
    definitions.ThematicBreak,
    node => ' ' + node.data.marker + ' '
  )

  handlers.replace(definitions.CodeBlock, (node, ctx) =>
    ctx.element('code', {}, node.data.literal)
  )

  handlers.replace(definitions.HtmlBlock, node => node.data.literal)
}

function registerImage(handlers: RenderHandlers, options: CondensedOptions) {
  const imageLink = {
    validateLink: options.links.condensedImage.validateLink,
    imageLinkLabel: options.labels.image,
    linkAttributes: { 'data-is-image': true }
  }

  handlers.replace(definitions.Image, (node, ctx) =>
    renderImageLink(node.data, ctx, imageLink)
  )
}

function registerTable(handlers: RenderHandlers) {
  handlers.replace(definitions.Table, (_node, ctx) => ctx.renderChildren(' '))

  for (const definition of [definitions.Row, definitions.HeaderRow]) {
    handlers.replace(definition, (_node, ctx) =>
      html.fragment(ctx.renderChildren(' '), ' |')
    )
  }

  handlers.replace(definitions.Cell, (_node, ctx) =>
    html.fragment('| ', ctx.renderChildren())
  )
}

export function createCondensedPlugin(options: CondensedOptions) {
  return defineRenderPlugin(handlers => {
    registerLineBreaks(handlers)
    registerBlocks(handlers)
    registerImage(handlers, options)
    registerTable(handlers)
  })
}
