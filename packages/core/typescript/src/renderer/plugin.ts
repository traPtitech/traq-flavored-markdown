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

/** Capture the ordered changes once, then apply them to each renderer's own handlers. */
export function defineRenderPlugin(configure: RenderPlugin): RenderPlugin {
  const changes: RenderPlugin[] = []
  let open = true

  function record(change: RenderPlugin) {
    if (!open) throw new TypeError('Renderer configuration has finished')
    changes.push(change)
  }

  const handlers: RenderHandlers = {
    add(definition, handler) {
      record(target => target.add(definition, handler))
    },
    replace(definition, handler) {
      record(target => target.replace(definition, handler))
    },
    wrap(definition, handler) {
      record(target => target.wrap(definition, handler))
    },
    attributes(definition, extra) {
      const snapshot =
        typeof extra === 'function' ? extra : mergeAttributes({}, extra)
      record(target => target.attributes(definition, snapshot))
    }
  }

  try {
    configure(Object.freeze(handlers))
  } finally {
    open = false
  }

  return target => {
    for (const change of changes) change(target)
  }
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
            insideLink: ctx.insideLink,
            document: ctx.document,
            index: ctx.index,
            parent: ctx.parent,
            resolve: ctx.resolve,
            visibleChildren: ctx.visibleChildren,
            renderChildren: ctx.renderChildren,
            renderNode: ctx.renderNode,
            fallback: ctx.fallback,
            get ancestors() {
              return ctx.ancestors
            },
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
