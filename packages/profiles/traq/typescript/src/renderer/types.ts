import type { Document } from '@traq-flavored-markdown/core'
import type {
  HtmlRenderer,
  RenderHandlers
} from '@traq-flavored-markdown/core/renderer'
import type { Output } from '@traq-flavored-markdown/sdk'

import type { MessageResourceLink } from '../messages/analysis.js'
import type { PresentationOptions, Serialization } from '../profile/options.js'

export type MessageViewOptions<T = string> = MessageOptions & Serialization<T>

export interface MessageOptions extends Omit<PresentationOptions, 'configure'> {
  origin: string
  configure?(views: {
    standard: RenderHandlers
    condensed: RenderHandlers
  }): void
}

export interface MessageRenderOptions {
  readonly omitTrailingLinks?: readonly ('file' | 'message')[]
}

export interface PreparedMessage<T = string> {
  renderStandard(options?: MessageRenderOptions): T
  renderCondensed(options?: MessageRenderOptions): T
  readonly resourceLinks: readonly MessageResourceLink[]
  readonly endsWithStandaloneLink: boolean
}

export interface MessageOutput<T = string> extends Output<T> {
  withOptions(options: MessageRenderOptions): Output<T>
}

export interface MessageView<T = string> {
  readonly renderer: HtmlRenderer<T> & Output<T>
  prepare(document: Document): PreparedMessage<T>
  readonly standard: MessageOutput<T>
  readonly condensed: MessageOutput<T>
  readonly resourceLinks: Output<readonly MessageResourceLink[]>
  readonly endsWithStandaloneLink: Output<boolean>
}
