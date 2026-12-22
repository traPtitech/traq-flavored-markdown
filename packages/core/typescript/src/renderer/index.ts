import { Document } from '../document.js'
import { escapeHtml } from './html.js'
import { type RenderPlugin, configureHandlers } from './plugin.js'
import type {
  Fallback,
  HtmlRenderer,
  Node,
  RenderContext,
  RenderPlan
} from './types.js'

export type {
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

    const fallback = (value: Node) => {
      const node = context.node(value)

      const output = renderFallback(escapeHtml(context.source.slice(node.span)))
      if (typeof output !== 'string') {
        throw new TypeError('Render fallback must return an HTML string')
      }

      return output
    }

    function visibleChildren(value: Node): readonly Node[] | string {
      const node = context.node(value)
      const replacement = replacements.get(node)
      if (replacement !== undefined) return replacement
      if (!omitted.size) return node.children

      return Object.freeze(node.children.filter(child => !omitted.has(child)))
    }

    function renderNode(value: Node, insideLink = false): string {
      const node = context.node(value)
      if (omitted.has(node)) return ''

      const handler = handlers.get(node.kind)
      if (!handler) return fallback(node)

      const { ancestors, index } = context.location(node)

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

        escape: escapeHtml,
        visibleChildren,

        renderChildren: (join = '', options = {}) => {
          const children = visibleChildren(node)
          if (typeof children === 'string') return escapeHtml(children)

          const renderChild = (child: Node) =>
            renderNode(child, insideLink || options.insideLink === true)

          return typeof join === 'string'
            ? children.map(renderChild).join(join)
            : join(
                Object.freeze(
                  children.map(node =>
                    Object.freeze({ node, html: renderChild(node) })
                  )
                )
              )
        },

        renderNode: node => renderNode(node, insideLink),
        fallback
      }

      const output = handler(node, renderContext)
      if (typeof output !== 'string') {
        throw new TypeError('Render handlers must return HTML strings')
      }

      return output
    }

    return roots
      .filter(node => !omitted.has(node))
      .map(node => renderNode(node))
      .join(plan.rootSeparator ?? '')
  }

  return Object.freeze({ render })
}
