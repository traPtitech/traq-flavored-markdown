import type { Document } from '@traq-flavored-markdown/core'
import {
  type HtmlRenderer as CoreRenderer,
  type HtmlSerializer,
  RenderCache,
  type RenderPlan
} from '@traq-flavored-markdown/core/renderer'
import {
  type Synchronous,
  assertSynchronous
} from '@traq-flavored-markdown/core/validation'

import { ast } from '../ast.js'
import { analyzeMessage } from '../messages/analysis.js'
import { normalizeTraqOrigin } from '../messages/resource-links.js'
import type { ResolvedOptions } from '../profile/options.js'
import { messageRenderPlan } from '../views/plan.js'
import type {
  HtmlRenderer,
  MessageRenderOptions,
  MessageView,
  PreparedMessage
} from './types.js'

export function renderInput() {
  return ast.map(document => ({ document, cache: new RenderCache() }))
}

type RenderInput = ReturnType<typeof renderInput>

export function htmlRenderer<T>(
  renderer: CoreRenderer,
  serialize: HtmlSerializer<T>,
  input: RenderInput
): HtmlRenderer<T> {
  const render = (document: Document, plan?: RenderPlan) => {
    const value = serialize(renderer.render(document, plan))
    assertSynchronous(value)

    return value
  }

  const output = input.map<T>(({ document, cache }) =>
    render(document, { cache })
  )

  return Object.freeze({ render, output })
}

export interface MessageViewOptions<T = string> {
  readonly origin: string
  readonly renderers: MessageRenderers<T>
}

export class MessageRenderers<T = string> {
  readonly #options: ResolvedOptions
  readonly #input: RenderInput

  constructor(
    readonly standard: HtmlRenderer<T>,
    readonly condensed: HtmlRenderer<T>,
    options: ResolvedOptions,
    input: RenderInput
  ) {
    this.#options = options
    this.#input = input
    Object.freeze(this)
  }

  static createView<T>({
    origin,
    renderers
  }: MessageViewOptions<T>): MessageView<T> {
    const prepare = createPreparation(origin, renderers.#options, renderers)
    const prepared = renderers.#input.map(({ document, cache }) =>
      prepare(document, cache)
    )

    function select(
      method: 'renderStandard' | 'renderCondensed',
      choices?: MessageRenderOptions
    ) {
      const omit = choices?.omitTrailingLinks
      const options = omit && { omitTrailingLinks: [...omit] }
      return prepared.map<T>(message => message[method](options))
    }

    return Object.freeze({
      prepare: (document: Document) => prepare(document),
      standard: (options?: MessageRenderOptions) =>
        select('renderStandard', options),
      condensed: (options?: MessageRenderOptions) =>
        select('renderCondensed', options),
      resourceLinks: prepared.map(message => message.resourceLinks),
      endsWithStandaloneLink: prepared.map(
        message => message.endsWithStandaloneLink
      )
    })
  }
}

function createPreparation<T>(
  origin: string,
  options: ResolvedOptions,
  { standard, condensed }: MessageRenderers<T>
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
  ): PreparedMessage<Synchronous<T>> {
    const analysis = analyzeMessage(document, resourceOrigin, destination =>
      cache.resolve(validateLink, destination)
    )
    let defaults: ReturnType<typeof messageRenderPlan> | undefined

    function plan(choices?: MessageRenderOptions) {
      if (choices) return messageRenderPlan(analysis, options.labels, choices)

      defaults ??= messageRenderPlan(analysis, options.labels)
      return defaults
    }

    const result: PreparedMessage<Synchronous<T>> = {
      renderStandard(choices) {
        const { roots, omittedNodes } = plan(choices)
        return standard.render(document, { roots, omittedNodes, cache })
      },
      renderCondensed(choices) {
        return condensed.render(document, {
          ...plan(choices),
          rootSeparator: ' ',
          cache
        })
      },
      resourceLinks: analysis.resourceLinks,
      endsWithStandaloneLink: analysis.endsWithStandaloneLink
    }

    return Object.freeze(result)
  }
}
