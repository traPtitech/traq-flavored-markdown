import { Document, nodePosition } from '../document.js'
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
import { type RenderPlugin, configureHandlers } from './plugin.js'
import type {
  Fallback,
  HtmlRenderer,
  Node,
  RenderContext,
  RenderPlan
} from './types.js'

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
    if (!(context instanceof Document)) {
      throw new TypeError('Expected a validated document')
    }

    for (const [kind, definition] of requiredContracts) {
      if (!context.hasDefinition(definition)) {
        throw new TypeError('Renderer requires a document schema for: ' + kind)
      }
    }

    const roots = (plan.roots ?? context.children).map(node =>
      context.node(node)
    )

    const omitted = new Set(
      [...(plan.omittedNodes ?? [])].map(node => context.node(node))
    )

    const replacements = new Map(
      [...(plan.childText ?? [])].map(([node, text]) => {
        if (typeof text !== 'string') {
          throw new TypeError('Child text must be a string')
        }

        return [context.node(node), text] as const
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
      const node = context.node(value)
      return asHtml(renderFallback(context.source.slice(node.span)))
    }

    function visibleChildren(value: Node): readonly Node[] | string {
      const node = context.node(value)
      const replacement = replacements.get(node)
      if (replacement !== undefined) return replacement
      if (!omitted.size) return node.children

      return Object.freeze(node.children.filter(child => !omitted.has(child)))
    }

    function renderNode(value: Node, insideLink = false): Html {
      const node = context.node(value)
      if (omitted.has(node)) return asHtml('')

      const handler = handlers.get(node.kind)
      if (!handler) return fallback(node)

      const { ancestors, index } = context[nodePosition](node)

      const renderContext: RenderContext = {
        insideLink,
        document: context,
        ancestors,
        index,

        parent: (definition, distance = 1) => {
          if (!Number.isInteger(distance) || distance < 1) return undefined

          const parent = ancestors.at(-distance)

          return parent && context.matches(parent, definition)
            ? parent
            : undefined
        },

        element,
        voidElement,
        resolve,
        visibleChildren,

        renderChildren: (separator = '', options = {}) => {
          const children = visibleChildren(node)
          if (typeof children === 'string') return asHtml(children)

          const renderChild = (child: Node) =>
            renderNode(child, insideLink || options.insideLink === true)

          return typeof separator === 'string'
            ? join(children.map(renderChild), separator)
            : asHtml(
                separator(
                  Object.freeze(
                    children.map(node =>
                      Object.freeze({ node, html: renderChild(node) })
                    )
                  )
                )
              )
        },

        renderNode: node => renderNode(node, insideLink),
        fallback
      }

      return handler(node, renderContext)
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
