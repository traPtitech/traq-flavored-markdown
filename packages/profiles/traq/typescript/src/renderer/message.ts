import type { Document } from '@traq-flavored-markdown/core'
import type { UrlPolicy } from '@traq-flavored-markdown/core/html'
import {
  type HtmlRenderer as CoreRenderer,
  type HtmlSerializer,
  type RenderInput,
  RenderSession
} from '@traq-flavored-markdown/core/renderer'
import {
  type Synchronous,
  assertSynchronous
} from '@traq-flavored-markdown/core/validation'

import { ast } from '../ast.js'
import { analyzeMessage } from '../messages/analysis.js'
import type { MessageLabels } from '../messages/labels.js'
import { normalizeTraqOrigin } from '../messages/resource-links.js'
import { messageViews } from '../views/plan.js'
import type {
  HtmlRenderer,
  MessageRenderOptions,
  MessageView,
  PreparedMessage
} from './types.js'

export function renderInput() {
  return ast.map(document => new RenderSession(document))
}

type SessionOutput = ReturnType<typeof renderInput>

export function htmlRenderer<T>(
  renderer: CoreRenderer,
  serialize: HtmlSerializer<T>,
  input: SessionOutput
): HtmlRenderer<T> {
  const render = (...args: RenderInput) => {
    const value = serialize(renderer.render(...args))
    assertSynchronous(value)

    return value
  }

  const output = input.map<T>(session => render(session.view()))

  return Object.freeze({ render, output })
}

export interface MessageViewOptions<T = string> {
  readonly origin: string
  readonly renderers: MessageRenderers<T>
}

interface MessagePolicy {
  readonly validateLink: UrlPolicy
  readonly labels: MessageLabels
}

export class MessageRenderers<T = string> {
  readonly #policy: MessagePolicy
  readonly #input: SessionOutput

  constructor(
    readonly standard: HtmlRenderer<T>,
    readonly condensed: HtmlRenderer<T>,
    policy: MessagePolicy,
    input: SessionOutput
  ) {
    this.#policy = policy
    this.#input = input
    Object.freeze(this)
  }

  static createView<T>({
    origin,
    renderers
  }: MessageViewOptions<T>): MessageView<T> {
    const prepare = createPreparation(origin, renderers.#policy, renderers)
    const prepared = renderers.#input.map(prepare)

    function select(
      method: 'renderStandard' | 'renderCondensed',
      choices?: MessageRenderOptions
    ) {
      const omit = choices?.omitTrailingLinks
      const options = omit && { omitTrailingLinks: [...omit] }
      return prepared.map<T>(message => message[method](options))
    }

    return Object.freeze({
      prepare: (document: Document) => prepare(new RenderSession(document)),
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
  { validateLink, labels }: MessagePolicy,
  { standard, condensed }: MessageRenderers<T>
) {
  const parsedOrigin = new URL(origin)
  if (!['http:', 'https:'].includes(parsedOrigin.protocol)) {
    throw new TypeError('Expected an HTTP(S) origin')
  }

  const resourceOrigin = normalizeTraqOrigin(origin)

  return function prepare(
    session: RenderSession
  ): PreparedMessage<Synchronous<T>> {
    const analysis = analyzeMessage(
      session.document,
      resourceOrigin,
      destination => session.allowsUrl(validateLink, destination)
    )
    const view = messageViews(session, analysis, labels)

    const result: PreparedMessage<Synchronous<T>> = {
      renderStandard: choices => standard.render(view('standard', choices)),
      renderCondensed: choices => condensed.render(view('condensed', choices)),
      resourceLinks: analysis.resourceLinks,
      endsWithStandaloneLink: analysis.endsWithStandaloneLink
    }

    return Object.freeze(result)
  }
}
