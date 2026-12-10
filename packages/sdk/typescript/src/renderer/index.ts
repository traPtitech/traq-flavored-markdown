import type { DocumentInput } from '@traq-flavored-markdown/core'
import { PresetBuilder } from '@traq-flavored-markdown/core/renderer'
import { createRenderer } from '@traq-flavored-markdown/core/renderer'
import { createHtmlPlugin as createCommonMarkHtmlPlugin } from '@traq-flavored-markdown/plugin-commonmark/renderer'
import { createHtmlPlugin as createExtensionsHtmlPlugin } from '@traq-flavored-markdown/plugin-extensions/renderer'
import { createHtmlPlugin as createTraqHtmlPlugin } from '@traq-flavored-markdown/plugin-traq/renderer'

import {
  analyzeMessage,
  messageContext,
  messageSchema
} from '../traq/messages/analysis.js'
import { normalizeTraqOrigin } from '../traq/messages/cards.js'
import { resolveOptions } from '../traq/profile/options.js'
import type {
  HtmlRendererOptions,
  ResolvedOptions
} from '../traq/profile/options.js'
import { configureCondensed } from '../traq/views/condensed.js'
import { messageRenderPlan } from '../traq/views/plan.js'
import { configureSpacing } from '../traq/views/spacing.js'
import type {
  MessageRenderer,
  MessageRendererOptions,
  PreparedMessage,
  RenderedMessage
} from './types.js'

export type { MessageAnalysis, MessageLink } from '../traq/messages/analysis.js'
export type { ResourceCard } from '../traq/messages/cards.js'
export type {
  HtmlPlugins,
  HtmlRendererOptions
} from '../traq/profile/options.js'
export type {
  MessageRenderer,
  MessageRendererOptions,
  MessageViewRenderer,
  PreparedMessage,
  RenderedMessage,
  RenderedMessageViews
} from './types.js'

function buildPreset(
  { plugins = [], configurePlugins, ...options }: ResolvedOptions,
  condensed = false
) {
  const commonPlugin = configureSpacing(
    createCommonMarkHtmlPlugin({
      ...options,
      ...options.links.standard,
      imageLinkLabel: options.labels.image
    }),
    options.xhtmlOut
  )

  const math = condensed ? options.condensedMath : options.math
  const extensionsPlugin = createExtensionsHtmlPlugin(math ? { math } : {})

  const traqPlugin = createTraqHtmlPlugin({
    ...options,
    ...options.links.reference
  })

  const defaults = condensed
    ? configureCondensed(commonPlugin, extensionsPlugin, traqPlugin, options)
    : {
        common: commonPlugin,
        extensions: extensionsPlugin,
        traq: traqPlugin
      }

  const selected = configurePlugins?.(defaults) ?? defaults

  const builder = new PresetBuilder()
    .add(selected.common)
    .add(selected.extensions)
    .add(selected.traq)

  for (const plugin of plugins) builder.add(plugin)

  return builder.build()
}

/** Compose the standard HTML handlers with optional third-party plugins. */
export function createHtmlPreset(options?: HtmlRendererOptions) {
  return buildPreset(resolveOptions(options))
}

/** Create a renderer with the standard HTML handlers. */
export function createHtmlRenderer(options?: HtmlRendererOptions) {
  const resolved = resolveOptions(options)
  return createRenderer(buildPreset(resolved), { schema: resolved.schema })
}

/** Create a message renderer with standard and condensed views from the same options. */
export function createMessageRenderer({
  origin,
  ...options
}: MessageRendererOptions): MessageRenderer {
  const parsedOrigin = new URL(origin)
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    throw new TypeError('Expected an HTTP(S) origin')
  }

  const cardOrigin = normalizeTraqOrigin(origin)
  const resolvedOptions = resolveOptions(options)
  const schema = resolvedOptions.schema.withAliasesFrom(messageSchema)

  const standardView = createRenderer(buildPreset(resolvedOptions), {
    schema
  })

  const condensedView = createRenderer(buildPreset(resolvedOptions, true), {
    schema
  })

  function prepare(document: DocumentInput): PreparedMessage {
    const context = messageContext(document, schema)
    const standard = standardView.createSession(context)
    const condensed = condensedView.createSession(context)

    const analysis = analyzeMessage(
      context,
      cardOrigin,
      resolvedOptions.links.standard.validateLink
    )

    const plan = messageRenderPlan(analysis, resolvedOptions.labels)

    const render = (compact: boolean): RenderedMessage => ({
      rawText: context.source.text,
      html: (compact ? condensed : standard).render({
        roots: plan.roots,
        omittedNodes: plan.omittedNodes,
        childText: compact ? plan.childText : undefined,
        rootSeparator: compact ? ' ' : ''
      }),
      cards: analysis.cards.map(card => ({ ...card }))
    })

    return Object.freeze({
      context,
      analysis,
      renderStandard: () => render(false),
      renderCondensed: () => render(true)
    })
  }

  return Object.freeze({
    prepare,

    render(document: DocumentInput) {
      const message = prepare(document)
      return {
        standard: message.renderStandard(),
        condensed: message.renderCondensed()
      }
    },

    standard: Object.freeze({
      render: (document: DocumentInput) => prepare(document).renderStandard()
    }),
    condensed: Object.freeze({
      render: (document: DocumentInput) => prepare(document).renderCondensed()
    })
  })
}
