import {
  type RenderHandlers,
  type RenderPlugin,
  createRenderer
} from '@traq-flavored-markdown/core/renderer'
import { createHtmlPlugin as createCommonmark } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraq } from '@traq-flavored-markdown/plugin-traq/renderer'

import { definitions } from '../nodes.js'
import {
  type HtmlRendererOptions,
  type MessageRendererOptions,
  type ResolvedOptions,
  type SynchronousSerializer,
  resolveOptions
} from '../profile/options.js'
import { configureCondensed } from '../views/condensed.js'
import { configureSpacing } from '../views/spacing.js'
import { MessageRenderers, htmlRenderer, renderInput } from './message.js'
import type { HtmlRenderer } from './types.js'

export type {
  HtmlRendererOptions,
  MessageRendererOptions,
  SynchronousSerializer
} from '../profile/options.js'
export {
  html,
  defineRenderPlugin,
  RenderSession
} from '@traq-flavored-markdown/core/renderer'
export type {
  Attributes,
  Html,
  HtmlContent,
  HtmlSerializer,
  RenderPlugin,
  RenderHandlers,
  RenderContext,
  RenderPlan,
  RenderView,
  RenderInput,
  RenderChange,
  Handler
} from '@traq-flavored-markdown/core/renderer'
export type {
  HtmlRenderer,
  MessageRenderOptions,
  MessageView,
  PreparedMessage
} from './types.js'
export type { MessageResourceLink } from '../messages/analysis.js'

export type { MessageRenderers, MessageViewOptions } from './message.js'
export const createMessageView = MessageRenderers.createView

function install(
  handlers: RenderHandlers,
  options: ResolvedOptions,
  condensed = false
) {
  createCommonmark({
    ...options,
    ...options.links.standard,
    imageLinkLabel: options.labels.image
  })(handlers)
  configureSpacing(handlers, definitions.Blockquote, options.xhtmlOut)
  const math = condensed ? options.condensedMath : options.math
  createExtensions(math ? { math } : {})(handlers)
  createTraq({ ...options, ...options.links.reference })(handlers)
  if (condensed) configureCondensed(handlers, options)
}

type Serialized<T> = { serialize: SynchronousSerializer<T> }
const identity = (markup: string) => markup

function buildRenderer(
  options: ResolvedOptions,
  plugins: readonly RenderPlugin[],
  condensed = false
) {
  return createRenderer(handlers => {
    install(handlers, options, condensed)

    for (const plugin of plugins) plugin(handlers)
  })
}

export function createHtmlRenderer(options?: HtmlRendererOptions): HtmlRenderer
export function createHtmlRenderer<T>(
  options: HtmlRendererOptions<unknown> & Serialized<T>
): HtmlRenderer<T>
export function createHtmlRenderer(
  options: HtmlRendererOptions<unknown> = {}
): HtmlRenderer<unknown> {
  const renderer = buildRenderer(resolveOptions(options), options.plugins ?? [])
  return htmlRenderer(renderer, options.serialize ?? identity, renderInput())
}

export function createMessageRenderers(
  options?: MessageRendererOptions
): MessageRenderers
export function createMessageRenderers<T>(
  options: MessageRendererOptions<unknown> & Serialized<T>
): MessageRenderers<T>
export function createMessageRenderers(
  options: MessageRendererOptions<unknown> = {}
): MessageRenderers<unknown> {
  const resolved = resolveOptions(options)
  const { shared = [], standard = [], condensed = [] } = options.plugins ?? {}
  const serialize = options.serialize ?? identity
  const input = renderInput()
  const full = buildRenderer(resolved, [...shared, ...standard])
  const compact = buildRenderer(resolved, [...shared, ...condensed], true)

  return new MessageRenderers(
    htmlRenderer(full, serialize, input),
    htmlRenderer(compact, serialize, input),
    resolved,
    input
  )
}
