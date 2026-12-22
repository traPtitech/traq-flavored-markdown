import type { Document } from '@traq-flavored-markdown/core'
import { validateLink as defaultLinkPolicy } from '@traq-flavored-markdown/core/html'
import {
  type HtmlRenderer,
  type RenderHandlers,
  type RenderPlan,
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
import type {
  MessageRenderOptions,
  MessageView,
  MessageViewOptions,
  PreparedMessage
} from './types.js'

export type { HtmlRendererOptions } from '../profile/options.js'
export type {
  HtmlRenderer,
  RenderPlugin,
  RenderHandlers,
  RenderContext,
  RenderPlan,
  Handler
} from '@traq-flavored-markdown/core/renderer'
export type {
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
  const validate = options.links?.validate ?? defaultLinkPolicy
  let activePolicy = validate

  const resolved = resolveOptions({
    ...options,
    links: {
      ...options.links,
      validate: destination => activePolicy(destination)
    }
  })

  let condensedView!: HtmlRenderer
  const standardView = createRenderer(standard => {
    install(standard, resolved)
    condensedView = createRenderer(condensed => {
      install(condensed, resolved, true)
      configure?.({ standard, condensed })
    })
  })

  function render(
    renderer: HtmlRenderer,
    document: Document,
    projection: RenderPlan | undefined,
    policy: typeof validate
  ) {
    // An application handler may render another message synchronously.
    const previous = activePolicy
    activePolicy = policy

    try {
      return renderer.render(document, projection)
    } finally {
      activePolicy = previous
    }
  }

  function prepare(document: Document): PreparedMessage {
    const decisions = new Map<string, boolean>()

    function allows(destination: string) {
      const previous = decisions.get(destination)
      if (previous !== undefined) return previous

      const allowed = validate(destination)
      decisions.set(destination, allowed)
      return allowed
    }

    const analysis = analyzeMessage(document, resourceOrigin, allows)
    let defaults: ReturnType<typeof messageRenderPlan> | undefined

    function plan(options?: MessageRenderOptions) {
      if (options) return messageRenderPlan(analysis, resolved.labels, options)

      defaults ??= messageRenderPlan(analysis, resolved.labels)
      return defaults
    }

    const result: PreparedMessage = {
      renderStandard(options) {
        const { roots, omittedNodes } = plan(options)
        return render(standardView, document, { roots, omittedNodes }, allows)
      },
      renderCondensed(options) {
        return render(
          condensedView,
          document,
          { ...plan(options), rootSeparator: ' ' },
          allows
        )
      },
      resourceLinks: analysis.resourceLinks,
      endsWithStandaloneLink: analysis.endsWithStandaloneLink
    }

    return Object.freeze(result)
  }

  const renderer: HtmlRenderer = {
    render: (document, plan) => render(standardView, document, plan, validate)
  }

  const view: MessageView = {
    renderer: Object.freeze(renderer),
    prepare,
    renderStandard: document => prepare(document).renderStandard(),
    renderCondensed: document => prepare(document).renderCondensed(),
    resourceLinks: document => prepare(document).resourceLinks,
    endsWithStandaloneLink: document => prepare(document).endsWithStandaloneLink
  }

  return Object.freeze(view)
}
