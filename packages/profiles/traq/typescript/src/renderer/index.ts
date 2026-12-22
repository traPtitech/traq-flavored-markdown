import type { Document } from '@traq-flavored-markdown/core'
import {
  type HtmlRenderer,
  type HtmlSerializer,
  RenderCache,
  type RenderHandlers,
  type RenderPlan,
  createRenderer
} from '@traq-flavored-markdown/core/renderer'
import { createHtmlPlugin as createCommonmark } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraq } from '@traq-flavored-markdown/plugin-traq/renderer'
import type { Output } from '@traq-flavored-markdown/sdk'
import { deriveOutput } from '@traq-flavored-markdown/sdk/spi'

import { ast } from '../ast.js'
import { definitions } from '../nodes.js'
import {
  type HtmlRendererOptions,
  type PresentationOptions,
  type ResolvedOptions,
  resolveOptions
} from '../profile/options.js'
import { configureCondensed } from '../views/condensed.js'
import { configureSpacing } from '../views/spacing.js'
import { createPreparation, messageOutput } from './message.js'
import type {
  MessageOptions,
  MessageView,
  MessageViewOptions
} from './types.js'

export type { HtmlRendererOptions } from '../profile/options.js'
export { html } from '@traq-flavored-markdown/core/renderer'
export type {
  Attributes,
  Html,
  HtmlContent,
  HtmlSerializer,
  HtmlRenderer,
  RenderPlugin,
  RenderHandlers,
  RenderContext,
  RenderPlan,
  Handler
} from '@traq-flavored-markdown/core/renderer'
export type {
  MessageOutput,
  MessageRenderOptions,
  MessageView,
  MessageViewOptions,
  PreparedMessage
} from './types.js'
export type { MessageResourceLink } from '../messages/analysis.js'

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

type Serialized<T> = { serialize: HtmlSerializer<T> }
type HtmlOutput<T> = HtmlRenderer<T> & Output<T>

const identity = (markup: string) => markup
const renderInput = () =>
  ast.map(document => ({ document, cache: new RenderCache() }))

function htmlOutput<T>(
  renderer: HtmlRenderer,
  serialize: HtmlSerializer<T>,
  input = renderInput()
): HtmlOutput<T> {
  const render = (document: Document, plan?: RenderPlan) =>
    serialize(renderer.render(document, plan))

  return deriveOutput(
    input,
    ({ document, cache }) => render(document, { cache }),
    { render }
  )
}

export function createHtmlRenderer(
  options?: HtmlRendererOptions
): HtmlOutput<string>
export function createHtmlRenderer<T>(
  options: PresentationOptions & Serialized<T>
): HtmlOutput<T>
export function createHtmlRenderer(
  options: HtmlRendererOptions<unknown> = {}
): HtmlOutput<unknown> {
  const resolved = resolveOptions(options)
  const renderer = createRenderer(handlers => {
    install(handlers, resolved)
    options.configure?.(handlers)
  })

  return htmlOutput(renderer, options.serialize ?? identity)
}

export function createMessageView(options: MessageViewOptions): MessageView
export function createMessageView<T>(
  options: MessageOptions & Serialized<T>
): MessageView<T>
export function createMessageView({
  origin,
  configure,
  serialize = identity,
  ...options
}: MessageViewOptions<unknown>): MessageView<unknown> {
  const resolved = resolveOptions(options)
  let condensedView!: HtmlRenderer

  const standardView = createRenderer(standard => {
    install(standard, resolved)
    condensedView = createRenderer(condensed => {
      install(condensed, resolved, true)
      configure?.({ standard, condensed })
    })
  })

  const prepare = createPreparation(
    origin,
    resolved,
    standardView,
    condensedView,
    serialize
  )
  const input = renderInput()
  const prepared = input.map(({ document, cache }) => prepare(document, cache))

  return Object.freeze({
    renderer: htmlOutput(standardView, serialize, input),
    prepare: (document: Document) => prepare(document),
    standard: messageOutput(prepared, 'renderStandard'),
    condensed: messageOutput(prepared, 'renderCondensed'),
    resourceLinks: prepared.map(message => message.resourceLinks),
    endsWithStandaloneLink: prepared.map(
      message => message.endsWithStandaloneLink
    )
  })
}
