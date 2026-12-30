import { type Document, isDocument } from '../document.js'
import { RenderCache } from './cache.js'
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
import { type RenderPlugin, configureHandlers } from './plugin.js'
import type { Fallback, HtmlRenderer, Node, RenderPlan } from './types.js'

export { RenderCache } from './cache.js'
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
  RenderPlan,
  RenderedChild,
  Handler,
  Fallback
} from './types.js'
export type { RenderHandlers, RenderPlugin } from './plugin.js'
export { defineRenderPlugin } from './plugin.js'

export function createRenderer(
  configure: RenderPlugin,
  renderFallback: Fallback = value => value
): HtmlRenderer {
  const { handlers, requiredContracts } = configureHandlers(configure)

  function render(context: Document, plan: RenderPlan = {}) {
    if (!isDocument(context)) {
      throw new TypeError('Expected a validated document')
    }

    for (const [kind, definition] of requiredContracts) {
      if (!context.hasDefinition(definition)) {
        throw new TypeError('Renderer requires a document schema for: ' + kind)
      }
    }

    function owned(node: Node) {
      context.indexOf(node)
      return node
    }

    const roots = (plan.roots ?? context.children).map(owned)
    const omitted = new Set([...(plan.omittedNodes ?? [])].map(owned))

    const replacements = new Map(
      [...(plan.childText ?? [])].map(([node, text]) => {
        if (typeof text !== 'string') {
          throw new TypeError('Child text must be a string')
        }

        return [owned(node), text] as const
      })
    )

    if (
      plan.rootSeparator !== undefined &&
      typeof plan.rootSeparator !== 'string'
    ) {
      throw new TypeError('Root separator must be a string')
    }

    const cache = plan.cache ?? new RenderCache()
    const resolve = cache.resolve.bind(cache)

    const fallback = (value: Node) => {
      const node = owned(value)
      return asHtml(renderFallback(context.source.slice(node.span)))
    }

    function visibleChildren(value: Node): readonly Node[] | string {
      const node = owned(value)
      const replacement = replacements.get(node)
      if (replacement !== undefined) return replacement
      if (!omitted.size) return node.children

      return Object.freeze(node.children.filter(child => !omitted.has(child)))
    }

    function renderNode(value: Node, insideLink = false): Html {
      const node = owned(value)
      if (omitted.has(node)) return asHtml('')

      const handler = handlers.get(node.kind)
      if (!handler) return fallback(node)

      return handler(node, new NodeContext(node, insideLink, session))
    }

    const session = {
      document: context,
      resolve,
      visibleChildren,
      fallback,
      renderNode
    }

    return serialize(
      join(
        roots.filter(node => !omitted.has(node)).map(node => renderNode(node)),
        plan.rootSeparator
      )
    )
  }

  return Object.freeze({ render })
}
