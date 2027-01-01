import { createRenderer } from '@traq-flavored-markdown/core/renderer'

import type {
  HtmlRendererOptions,
  MessageRendererOptions,
  SynchronousSerializer
} from '../profile/options.js'
import { createProfile } from '../profile/plugins.js'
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

type Serialized<T> = { serialize: SynchronousSerializer<T> }
const identity = (markup: string) => markup

export function createHtmlRenderer(options?: HtmlRendererOptions): HtmlRenderer
export function createHtmlRenderer<T>(
  options: HtmlRendererOptions<unknown> & Serialized<T>
): HtmlRenderer<T>
export function createHtmlRenderer(
  options: HtmlRendererOptions<unknown> = {}
): HtmlRenderer<unknown> {
  const profile = createProfile(options)
  const renderer = createRenderer([
    ...profile.standard,
    ...(options.plugins ?? [])
  ])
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
  const profile = createProfile(options).forMessages()
  const { shared = [], standard = [], condensed = [] } = options.plugins ?? {}
  const serialize = options.serialize ?? identity
  const input = renderInput()
  const full = createRenderer([...profile.standard, ...shared, ...standard])
  const compact = createRenderer([
    ...profile.condensed,
    ...shared,
    ...condensed
  ])

  return new MessageRenderers(
    htmlRenderer(full, serialize, input),
    htmlRenderer(compact, serialize, input),
    profile.policy,
    input
  )
}
