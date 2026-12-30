import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import { createHtmlPlugin as createCommonmark } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraq } from '@traq-flavored-markdown/plugin-traq/renderer'

import {
  type HtmlRendererOptions,
  type MessageRendererOptions,
  type ResolvedOptions,
  type SynchronousSerializer,
  resolveOptions
} from '../profile/options.js'
import { createCondensedPlugin } from '../views/condensed.js'
import { createSpacingPlugin } from '../views/spacing.js'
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

function sharedPlugins(options: ResolvedOptions) {
  return [
    createCommonmark({
      ...options,
      ...options.links.standard,
      imageLinkLabel: options.labels.image
    }),
    createTraq({ ...options, ...options.links.reference })
  ]
}

function standardPlugins(options: ResolvedOptions) {
  return [
    createExtensions(options.math ? { math: options.math } : {}),
    createSpacingPlugin(options.xhtmlOut)
  ]
}

type Serialized<T> = { serialize: SynchronousSerializer<T> }
const identity = (markup: string) => markup

export function createHtmlRenderer(options?: HtmlRendererOptions): HtmlRenderer
export function createHtmlRenderer<T>(
  options: HtmlRendererOptions<unknown> & Serialized<T>
): HtmlRenderer<T>
export function createHtmlRenderer(
  options: HtmlRendererOptions<unknown> = {}
): HtmlRenderer<unknown> {
  const resolved = resolveOptions(options)
  const renderer = createRenderer([
    ...sharedPlugins(resolved),
    ...standardPlugins(resolved),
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
  const resolved = resolveOptions(options)
  const { shared = [], standard = [], condensed = [] } = options.plugins ?? {}
  const serialize = options.serialize ?? identity
  const input = renderInput()
  const base = sharedPlugins(resolved)
  const full = createRenderer([
    ...base,
    ...standardPlugins(resolved),
    ...shared,
    ...standard
  ])
  const compact = createRenderer([
    ...base,
    createExtensions(
      resolved.condensedMath ? { math: resolved.condensedMath } : {}
    ),
    createCondensedPlugin(resolved),
    ...shared,
    ...condensed
  ])

  return new MessageRenderers(
    htmlRenderer(full, serialize, input),
    htmlRenderer(compact, serialize, input),
    resolved,
    input
  )
}
