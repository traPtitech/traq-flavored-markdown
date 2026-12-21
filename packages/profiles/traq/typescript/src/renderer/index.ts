import type { Document } from '@traq-flavored-markdown/core'
import {
  type HtmlRenderer,
  type RenderHandlers,
  createRenderer
} from '@traq-flavored-markdown/core/renderer'
import { createHtmlPlugin as createCommonmark } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensions } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraq } from '@traq-flavored-markdown/plugin-traq/renderer'

import { analyzeMessage } from '../messages/analysis.js'
import { normalizeTraqOrigin } from '../messages/resource-links.js'
import { definitions } from '../nodes.js'
import {
  type HtmlRendererOptions,
  type ResolvedOptions,
  resolveOptions
} from '../profile/options.js'
import { configureCondensed } from '../views/condensed.js'
import { messageRenderPlan } from '../views/plan.js'
import { configureSpacing } from '../views/spacing.js'
import type { MessageView, MessageViewOptions } from './types.js'

export type { HtmlRendererOptions } from '../profile/options.js'
export type {
  HtmlRenderer,
  RenderPlugin,
  RenderHandlers,
  RenderContext,
  RenderPlan,
  Handler
} from '@traq-flavored-markdown/core/renderer'
export type { MessageView, MessageViewOptions } from './types.js'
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

export function createHtmlRenderer(
  options: HtmlRendererOptions = {}
): HtmlRenderer {
  const resolved = resolveOptions(options)
  return createRenderer(handlers => {
    install(handlers, resolved)
    options.configure?.(handlers)
  })
}

export function createMessageView({
  origin,
  configure,
  ...options
}: MessageViewOptions): MessageView {
  const parsedOrigin = new URL(origin)
  if (!['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new TypeError('Expected an HTTP(S) origin')
  }

  const resourceOrigin = normalizeTraqOrigin(origin)
  const resolved = resolveOptions(options)
  let condensedView!: HtmlRenderer
  const standardView = createRenderer(standard => {
    install(standard, resolved)
    condensedView = createRenderer(condensed => {
      install(condensed, resolved, true)
      configure?.({ standard, condensed })
    })
  })

  const cache = options.links?.validate
    ? undefined
    : new WeakMap<Document, ReturnType<typeof analyzeMessage>>()

  function analyze(document: Document) {
    const cached = cache?.get(document)
    if (cached) return cached

    const analysis = analyzeMessage(
      document,
      resourceOrigin,
      resolved.links.standard.validateLink
    )
    cache?.set(document, analysis)
    return analysis
  }

  const view: MessageView = {
    renderStandard(document) {
      const { roots, omittedNodes } = messageRenderPlan(
        analyze(document),
        resolved.labels
      )
      return standardView.render(document, { roots, omittedNodes })
    },
    renderCondensed(document) {
      return condensedView.render(document, {
        ...messageRenderPlan(analyze(document), resolved.labels),
        rootSeparator: ' '
      })
    },
    resourceLinks: document => analyze(document).resourceLinks,
    endsWithResourceLink: document => analyze(document).endsWithResourceLink
  }

  return Object.freeze(view)
}
