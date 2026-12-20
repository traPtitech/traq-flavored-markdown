import type { DeepReadonly, DocumentInput, Node, Span } from '../ast.js'
import type { DocumentConsumer } from '../document-consumer.js'
import type { DocumentContext } from '../document.js'
import type { NodeDefinition, NodeVariant } from '../nodes.js'

export type { DocumentInput, Node, Document } from '../ast.js'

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

  /** Narrow an owned node using a contract already validated by its schema. */
  matches<Variant extends NodeVariant>(
    node: Node,
    definition: NodeDefinition<Variant>
  ): node is Node & Node<Variant>

  /** Get a typed ancestor whose contract was validated by the document schema. */
  parent<Variant extends NodeVariant>(
    definition: NodeDefinition<Variant>,
    distance?: number
  ): Node<Variant> | undefined

  source: string
  /** Escape text before including it in a custom HTML handler. */
  escape(text: string): string

  /** Dispatch visible children, then join them. childText bypasses the join callback. */
  renderChildren(
    join?: string | ((children: readonly RenderedChild[]) => string),
    options?: { insideLink?: boolean | undefined }
  ): string

  /** Dispatch an existing document node with its original ancestry and plan. */
  renderNode(node: Node): string
  sourceSlice(span: Span): string
  fallback(node: Node): string
}

/** Handlers return trusted HTML. Escape values obtained from the document. */
export type Handler<K extends NodeVariant = NodeVariant> = (
  node: Node & DeepReadonly<K>,
  context: RenderContext
) => string

/** Receives HTML-escaped source for a node without a render handler. */
export type Fallback = (escapedSource: string) => string

declare const identity: unique symbol

export interface HtmlPreset {
  readonly [identity]: 'html-preset'
}

/** Presentation changes keyed by original or snapshot nodes in this document. */
export interface RenderPlan {
  roots?: readonly Node[] | undefined
  omittedNodes?: ReadonlySet<Node> | undefined
  /** Plain text to show in place of a node's rendered children. */
  childText?: ReadonlyMap<Node, string> | undefined
  /** Separator between selected roots, for flattened document views. */
  rootSeparator?: string | undefined
}

export interface RenderSession {
  readonly context: DocumentContext
  render(plan?: RenderPlan): string
}

export interface Renderer {
  createSession(document: DocumentInput): RenderSession

  render: DocumentConsumer<string, [plan?: RenderPlan]>
}
