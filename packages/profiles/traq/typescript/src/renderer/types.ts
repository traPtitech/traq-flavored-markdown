import type { Document } from '@traq-flavored-markdown/core'
import type { HtmlRenderer as CoreRenderer } from '@traq-flavored-markdown/core/renderer'
import type { Synchronous } from '@traq-flavored-markdown/core/validation'
import type { Output } from '@traq-flavored-markdown/sdk'

import type { MessageResourceLink } from '../messages/analysis.js'
import type { MessageRenderers } from './message.js'

export interface HtmlRenderer<T = string> extends CoreRenderer<Synchronous<T>> {
  readonly output: Output<T>
}

export interface MessageViewOptions<T = string> {
  readonly origin: string
  readonly renderers: MessageRenderers<T>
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

export interface MessageView<T = string> {
  prepare(document: Document): PreparedMessage<T>
  standard(options?: MessageRenderOptions): Output<T>
  condensed(options?: MessageRenderOptions): Output<T>
  readonly resourceLinks: Output<readonly MessageResourceLink[]>
  readonly endsWithStandaloneLink: Output<boolean>
}
