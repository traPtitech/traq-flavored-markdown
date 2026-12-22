import type { Document } from '@traq-flavored-markdown/core'
import type {
  HtmlRenderer,
  RenderHandlers
} from '@traq-flavored-markdown/core/renderer'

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

export interface MessageRenderOptions {
  readonly omitTrailingLinks?: readonly ('file' | 'message')[]
}

export interface PreparedMessage {
  renderStandard(options?: MessageRenderOptions): string
  renderCondensed(options?: MessageRenderOptions): string
  readonly resourceLinks: readonly MessageResourceLink[]
  readonly endsWithStandaloneLink: boolean
}

export interface MessageView {
  readonly renderer: HtmlRenderer
  prepare(document: Document): PreparedMessage
  renderStandard(document: Document): string
  renderCondensed(document: Document): string
  resourceLinks(document: Document): readonly MessageResourceLink[]
  endsWithStandaloneLink(document: Document): boolean
}
