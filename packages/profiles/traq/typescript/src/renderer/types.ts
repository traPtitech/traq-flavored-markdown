import type { Document } from '@traq-flavored-markdown/core'
import type { RenderHandlers } from '@traq-flavored-markdown/core/renderer'

import type { MessageResourceLink } from '../messages/analysis.js'
import type { HtmlRendererOptions } from '../profile/options.js'

export interface MessageViewOptions extends Omit<
  HtmlRendererOptions,
  'configure'
> {
  origin: string
  configure?(views: {
    standard: RenderHandlers
    condensed: RenderHandlers
  }): void
}

export interface MessageView {
  renderStandard(document: Document): string
  renderCondensed(document: Document): string
  resourceLinks(document: Document): readonly MessageResourceLink[]
  endsWithResourceLink(document: Document): boolean
}
