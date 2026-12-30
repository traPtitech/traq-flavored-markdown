import { ancestorsOf, siblingIndex } from '../document.js'
import type { NodeDefinition } from '../nodes.js'
import type { DeepReadonly, Node, NodeVariant } from '../tree.js'
import {
  type Attributes,
  type Html,
  type HtmlContent,
  asHtml,
  element as createElement,
  voidElement as createVoidElement,
  join,
  mergeAttributes
} from './content.js'
import type { RenderContext, RenderedChild } from './types.js'

type Dispatch = Pick<
  RenderContext,
  'document' | 'allowsUrl' | 'visibleChildren' | 'fallback'
> & {
  renderNode(node: Node, insideLink: boolean): Html
}

export class NodeContext implements RenderContext {
  readonly #node: Node
  readonly #dispatch: Dispatch
  #ancestors?: readonly Node[]

  constructor(
    node: Node,
    readonly insideLink: boolean,
    dispatch: Dispatch,
    readonly element: typeof createElement = createElement,
    readonly voidElement: typeof createVoidElement = createVoidElement
  ) {
    this.#node = node
    this.#dispatch = dispatch
  }

  get document() {
    return this.#dispatch.document
  }

  get index() {
    return this.document[siblingIndex](this.#node)
  }

  get ancestors() {
    return (this.#ancestors ??= this.document[ancestorsOf](this.#node))
  }

  get visibleChildren() {
    return this.#dispatch.visibleChildren
  }

  get allowsUrl() {
    return this.#dispatch.allowsUrl
  }

  get fallback() {
    return this.#dispatch.fallback
  }

  parent<V extends NodeVariant>(
    definition: NodeDefinition<V>,
    distance = 1
  ): (Node & DeepReadonly<V>) | undefined {
    if (!Number.isInteger(distance) || distance < 1) return undefined

    let parent = this.document.parentOf(this.#node)

    for (let i = 1; parent && i < distance; i++) {
      parent = this.document.parentOf(parent)
    }

    return parent && this.document.matches(parent, definition)
      ? parent
      : undefined
  }

  renderNode(node: Node) {
    return this.#dispatch.renderNode(node, this.insideLink)
  }

  renderChildren(
    separator:
      string | ((children: readonly RenderedChild[]) => HtmlContent) = '',
    { insideLink = false }: { insideLink?: boolean | undefined } = {}
  ) {
    const children = this.visibleChildren(this.#node)
    if (typeof children === 'string') return asHtml(children)

    const renderChild = (child: Node) =>
      this.#dispatch.renderNode(child, this.insideLink || insideLink === true)

    if (typeof separator === 'string') {
      return join(children.map(renderChild), separator)
    }

    const rendered = children.map(node =>
      Object.freeze({ node, html: renderChild(node) })
    )

    return asHtml(separator(Object.freeze(rendered)))
  }

  withAttributes(attributes: () => Attributes) {
    const extend = (base: Attributes) => mergeAttributes(base, attributes())

    return new NodeContext(
      this.#node,
      this.insideLink,
      this.#dispatch,
      (tag, attrs, ...children) =>
        this.element(tag, extend(attrs), ...children),
      (tag, attrs, xhtml) => this.voidElement(tag, extend(attrs), xhtml)
    )
  }
}
