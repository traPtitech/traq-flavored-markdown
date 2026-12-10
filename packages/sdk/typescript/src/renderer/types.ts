import type { DocumentContext } from '@traq-flavored-markdown/core'
import type { ReadonlyDocument } from '@traq-flavored-markdown/core/renderer'

import type { MessageAnalysis } from '../traq/messages/analysis.js'
import type { ResourceCard } from '../traq/messages/cards.js'
import type { HtmlRendererOptions } from '../traq/profile/options.js'

export interface MessageRendererOptions extends HtmlRendererOptions {
  origin: string
}

export interface RenderedMessage {
  rawText: string
  html: string
  cards: ResourceCard[]
}

export interface RenderedMessageViews {
  standard: RenderedMessage
  condensed: RenderedMessage
}

export interface MessageViewRenderer {
  render(document: ReadonlyDocument | DocumentContext): RenderedMessage
}

export interface PreparedMessage {
  readonly context: DocumentContext
  readonly analysis: MessageAnalysis
  standard(): RenderedMessage
  condensed(): RenderedMessage
}

export interface MessageRenderer {
  prepare(document: ReadonlyDocument | DocumentContext): PreparedMessage
  render(document: ReadonlyDocument | DocumentContext): RenderedMessageViews
  readonly standard: MessageViewRenderer
  readonly condensed: MessageViewRenderer
}
