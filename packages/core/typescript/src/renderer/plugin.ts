import type { DefinedNode, NodeDefinition } from '../nodes.js'
import {
  type Attributes,
  type Html,
  type HtmlContent,
  asHtml,
  mergeAttributes
} from './content.js'
import type { Node, RenderContext } from './types.js'

export type RenderPlugin = (handlers: RenderHandlers) => void

type Implementation<D extends NodeDefinition> = (
  node: DefinedNode<D>,
  context: RenderContext
) => HtmlContent

type Wrapper<D extends NodeDefinition> = (
  node: DefinedNode<D>,
  context: RenderContext,
  next: () => Html
) => HtmlContent

type ExtraAttributes<D extends NodeDefinition> =
  Attributes | ((node: DefinedNode<D>, context: RenderContext) => Attributes)

export interface RenderHandlers {
  add<D extends NodeDefinition>(definition: D, handler: Implementation<D>): void
  replace<D extends NodeDefinition>(
    definition: D,
    handler: Implementation<D>
  ): void
  wrap<D extends NodeDefinition>(definition: D, handler: Wrapper<D>): void
  attributes<D extends NodeDefinition>(
    definition: D,
    extra: ExtraAttributes<D>
  ): void
}

function constantAttributes(values: Attributes) {
  const attributes = mergeAttributes({}, values)
  return () => attributes
}

export function configureHandlers(configure: RenderPlugin) {
  const handlers = new Map<
    string,
    (node: Node, context: RenderContext) => Html
  >()
  const requiredContracts = new Map<string, NodeDefinition>()
  let open = true

  function register<D extends NodeDefinition>(
    definition: D,
    handler: Implementation<D>,
    replace: boolean
  ) {
    if (!open) throw new TypeError('Renderer configuration has finished')

    const { kind } = definition
    if (typeof kind !== 'string' || typeof handler !== 'function') {
      throw new TypeError('Expected a node definition and a handler')
    }

    const existing = requiredContracts.get(kind)
    if (Boolean(existing) !== replace) {
      throw new TypeError(
        (replace ? 'Missing' : 'Duplicate') + ' handler: ' + kind
      )
    }
    if (existing && existing !== definition) {
      throw new TypeError('Conflicting node definition: ' + kind)
    }

    requiredContracts.set(kind, definition)
    handlers.set(kind, (node, context) =>
      asHtml(handler(node as DefinedNode<D>, context))
    )
  }

  const api: RenderHandlers = {
    add(definition, handler) {
      register(definition, handler, false)
    },
    replace(definition, handler) {
      register(definition, handler, true)
    },
    attributes(definition, extra) {
      const previous = handlers.get(definition.kind)
      if (!previous) throw new TypeError('Missing handler: ' + definition.kind)

      const getAttributes =
        typeof extra === 'function' ? extra : constantAttributes(extra)

      register(
        definition,
        (node, ctx) => {
          const extend = (base: Attributes) =>
            mergeAttributes(base, getAttributes(node, ctx))

          return previous(node, {
            ...ctx,
            element: (tag, attrs, ...children) =>
              ctx.element(tag, extend(attrs), ...children),
            voidElement: (tag, attrs, xhtml) =>
              ctx.voidElement(tag, extend(attrs), xhtml)
          })
        },
        true
      )
    },
    wrap(definition, handler) {
      const previous = handlers.get(definition.kind)
      if (!previous) throw new TypeError('Missing handler: ' + definition.kind)

      register(
        definition,
        (node, context) =>
          handler(node, context, () => previous(node, context)),
        true
      )
    }
  }

  try {
    configure(Object.freeze(api))
    return { handlers, requiredContracts }
  } finally {
    open = false
  }
}
