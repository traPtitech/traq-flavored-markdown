import type { Document } from '../document.js'
import type { NodeDefinition } from '../nodes.js'
import type { DeepReadonly, Node, NodeVariant } from '../tree.js'
import type { Html, HtmlContent, element, voidElement } from './content.js'
import type { RenderPlan, RenderView } from './view.js'

export type { Document } from '../document.js'
export type { Node } from '../tree.js'

export interface RenderedChild {
  readonly node: Node
  readonly html: Html
}

export interface RenderContext {
  /** Rendering a link's label; handlers must not create another anchor. */
  readonly insideLink: boolean
  /** Ancestors in outermost-to-innermost order, excluding the current node. */
  readonly ancestors: readonly Node[]
  /** Position among the node's original siblings. */
  readonly index: number

  readonly document: Document

  /** Get a typed ancestor whose contract was validated by the document schema. */
  parent<Variant extends NodeVariant>(
    definition: NodeDefinition<Variant>,
    distance?: number
  ): (Node & DeepReadonly<Variant>) | undefined

  /** Create the node's main element with attributes supplied by plugins. */
  readonly element: typeof element
  readonly voidElement: typeof voidElement
  readonly allowsUrl: RenderView['allowsUrl']

  /** Resolve replacements and omissions before projecting a node's children. */
  visibleChildren(node: Node): readonly Node[] | string

  /** Dispatch visible children, then join them. Replacement text bypasses the join callback. */
  renderChildren(
    join?: string | ((children: readonly RenderedChild[]) => HtmlContent),
    options?: { insideLink?: boolean | undefined }
  ): Html

  /** Dispatch an existing document node with its original ancestry and plan. */
  renderNode(node: Node): Html
  fallback(node: Node): Html
}

export type Handler<K extends NodeVariant = NodeVariant> = (
  node: Node & DeepReadonly<K>,
  context: RenderContext
) => HtmlContent

export type Fallback = (source: string) => HtmlContent

export type HtmlSerializer<T> = (markup: string) => T

export type RenderInput =
  [document: Document, plan?: RenderPlan] | [view: RenderView]

export interface HtmlRenderer<T = string> {
  render(...input: RenderInput): T
}
