import type { Document } from '@traq-flavored-markdown/core'
import {
  type HtmlRenderer,
  type HtmlSerializer,
  RenderCache
} from '@traq-flavored-markdown/core/renderer'
import type { Output } from '@traq-flavored-markdown/sdk'
import { deriveOutput } from '@traq-flavored-markdown/sdk/spi'

import { analyzeMessage } from '../messages/analysis.js'
import { normalizeTraqOrigin } from '../messages/resource-links.js'
import type { ResolvedOptions } from '../profile/options.js'
import { messageRenderPlan } from '../views/plan.js'
import type {
  MessageOutput,
  MessageRenderOptions,
  PreparedMessage
} from './types.js'

export function createPreparation<T>(
  origin: string,
  options: ResolvedOptions,
  standard: HtmlRenderer,
  condensed: HtmlRenderer,
  serialize: HtmlSerializer<T>
) {
  const parsedOrigin = new URL(origin)
  if (!['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new TypeError('Expected an HTTP(S) origin')
  }

  const resourceOrigin = normalizeTraqOrigin(origin)
  const { validateLink } = options.links.standard

  return function prepare(
    document: Document,
    cache = new RenderCache()
  ): PreparedMessage<T> {
    const analysis = analyzeMessage(document, resourceOrigin, destination =>
      cache.resolve(validateLink, destination)
    )
    let defaults: ReturnType<typeof messageRenderPlan> | undefined

    function plan(choices?: MessageRenderOptions) {
      if (choices) return messageRenderPlan(analysis, options.labels, choices)

      defaults ??= messageRenderPlan(analysis, options.labels)
      return defaults
    }

    const result: PreparedMessage<T> = {
      renderStandard(choices) {
        const { roots, omittedNodes } = plan(choices)
        return serialize(
          standard.render(document, { roots, omittedNodes, cache })
        )
      },
      renderCondensed(choices) {
        return serialize(
          condensed.render(document, {
            ...plan(choices),
            rootSeparator: ' ',
            cache
          })
        )
      },
      resourceLinks: analysis.resourceLinks,
      endsWithStandaloneLink: analysis.endsWithStandaloneLink
    }

    return Object.freeze(result)
  }
}

export function messageOutput<T>(
  prepared: Output<PreparedMessage<T>>,
  method: 'renderStandard' | 'renderCondensed'
): MessageOutput<T> {
  return deriveOutput(prepared, message => message[method](), {
    withOptions({ omitTrailingLinks }: MessageRenderOptions) {
      const choices = omitTrailingLinks && {
        omitTrailingLinks: [...omitTrailingLinks]
      }
      return deriveOutput(prepared, message => message[method](choices), {})
    }
  })
}
