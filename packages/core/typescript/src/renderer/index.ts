import {
  type Html,
  asHtml,
  element,
  fragment,
  isBlank,
  join,
  mergeAttributes,
  raw,
  serialize,
  voidElement
} from './content.js'
import { NodeContext } from './context.js'
import { type RendererConfig, compileHandlers } from './plugin.js'
import type { Fallback, HtmlRenderer, Node, RenderInput } from './types.js'
import { RenderSession, RenderView } from './view.js'

export {
  RenderSession,
  type RenderChange,
  type RenderPlan,
  type RenderView
} from './view.js'
export type { Attributes, Html, HtmlContent } from './content.js'
export const html = Object.freeze({
  element,
  voidElement,
  fragment,
  join,
  raw,
  isBlank,
  mergeAttributes
})

export type {
  HtmlSerializer,
  Node,
  Document,
  HtmlRenderer,
  RenderContext,
  RenderInput,
  RenderedChild,
  Handler,
  Fallback
} from './types.js'
export type {
  RenderHandlers,
  RenderPlugin,
  RenderSetup,
  RendererConfig
} from './plugin.js'
export { defineRenderPlugin } from './plugin.js'

export function createRenderer(
  config: RendererConfig,
  renderFallback: Fallback = value => value
): HtmlRenderer {
  const handlers = compileHandlers(config)

  function render(...[input, plan]: RenderInput) {
    const prepared = RenderView.isView(input)
    if (prepared && plan !== undefined) {
      throw new TypeError('A prepared view already has a render plan')
    }

    const view = prepared ? input : new RenderSession(input).view(plan)

    const { document, roots, rootSeparator, allowsUrl, visibleChildren } = view

    for (const [kind, { definition }] of handlers) {
      if (!document.hasDefinition(definition)) {
        throw new TypeError('Renderer requires a document schema for: ' + kind)
      }
    }

    function fallback(node: Node) {
      if (view.isOmitted(node)) return asHtml('')

      return asHtml(renderFallback(document.source.slice(node.span)))
    }

    function renderNode(node: Node, insideLink = false): Html {
      if (view.isOmitted(node)) return asHtml('')

      const handler = handlers.get(node.kind)
      if (!handler) return fallback(node)

      return handler.render(node, new NodeContext(node, insideLink, dispatch))
    }

    const dispatch = {
      document,
      allowsUrl,
      visibleChildren,
      fallback,
      renderNode
    }

    return serialize(
      join(
        roots.map(node => renderNode(node)),
        rootSeparator
      )
    )
  }

  return Object.freeze({ render })
}
