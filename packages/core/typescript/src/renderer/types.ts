import type { DeepReadonly, Node } from '../ast.js'
import type { Document } from '../document.js'
import type { NodeDefinition, NodeVariant } from '../nodes.js'

export type { Node, Document } from '../ast.js'

export interface RenderedChild {
  readonly node: Node
  readonly html: string
}

export interface RenderContext {
  /** Rendering a link's label; handlers must not create another anchor. */
  insideLink: boolean
  /** Ancestors in outermost-to-innermost order, excluding the current node. */
  ancestors: readonly Node[]
  /** Position among the node's original siblings. */
  index: number

  readonly document: Document

  /** Get a typed ancestor whose contract was validated by the document schema. */
  parent<Variant extends NodeVariant>(
    definition: NodeDefinition<Variant>,
    distance?: number
  ): (Node & DeepReadonly<Variant>) | undefined

  /** Escape text before including it in a custom HTML handler. */
  escape(text: string): string

  /** Resolve replacements and omissions before projecting a node's children. */
  visibleChildren(node: Node): readonly Node[] | string

  /** Dispatch visible children, then join them. childText bypasses the join callback. */
  renderChildren(
    join?: string | ((children: readonly RenderedChild[]) => string),
    options?: { insideLink?: boolean | undefined }
  ): string

  /** Dispatch an existing document node with its original ancestry and plan. */
  renderNode(node: Node): string
  fallback(node: Node): string
}

/** Handlers return trusted HTML. Escape values obtained from the document. */
export type Handler<K extends NodeVariant = NodeVariant> = (
  node: Node & DeepReadonly<K>,
  context: RenderContext
) => string

/** Receives HTML-escaped source for a node without a render handler. */
export type Fallback = (escapedSource: string) => string

/** Presentation changes keyed by original or snapshot nodes in this document. */
export interface RenderPlan {
  roots?: readonly Node[] | undefined
  omittedNodes?: ReadonlySet<Node> | undefined
  /** Plain text to show in place of a node's rendered children. */
  childText?: ReadonlyMap<Node, string> | undefined
  /** Separator between selected roots, for flattened document views. */
  rootSeparator?: string | undefined
}

export interface HtmlRenderer {
  render(document: Document, plan?: RenderPlan): string
}
