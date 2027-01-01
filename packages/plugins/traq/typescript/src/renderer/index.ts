import {
  type RenderPlugin,
  defineRenderPlugin,
  html
} from '@traq-flavored-markdown/core/renderer'
import { definitions } from '@traq-flavored-markdown/plugin-traq/nodes'

import { referenceRenderer } from './reference.js'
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

export function createHtmlPlugin(options: TraqHtmlOptions = {}): RenderPlugin {
  const { xhtmlOut = false } = options
  const reference = referenceRenderer(options)
  const stamp = stampRenderer(options)

  return defineRenderPlugin(handlers => {
    handlers.add(definitions.Reference, (node, ctx) =>
      reference(node.data, ctx)
    )

    handlers.add(definitions.Spoiler, (_node, ctx) =>
      ctx.element('span', { class: 'spoiler' }, ctx.renderChildren())
    )

    handlers.add(definitions.BlankLine, (_node, ctx) =>
      html.fragment(ctx.voidElement('br', {}, xhtmlOut), '\n')
    )

    handlers.add(definitions.Embedding, node => node.data.literal)
    handlers.add(definitions.Stamp, (node, ctx) => stamp(node.data, ctx))
  })
}
