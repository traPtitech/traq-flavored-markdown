import { type Document, isDocument } from '../document.js'
import type { Node } from '../tree.js'
import { evaluateUrlPolicy } from './html.js'

export type RenderChange =
  | { readonly kind: 'omit'; readonly node: Node }
  | {
      readonly kind: 'replaceChildren'
      readonly node: Node
      readonly text: string
    }

export interface RenderPlan {
  readonly roots?: readonly Node[]
  readonly rootSeparator?: string
  readonly changes?: readonly RenderChange[]
}

type Policy = (destination: string) => boolean

/** One preparation shares URL decisions across views of the same document. */
export class RenderSession {
  #decisions?: WeakMap<Policy, Map<string, boolean>>
  #defaultView?: RenderView

  constructor(readonly document: Document) {
    if (!isDocument(document)) {
      throw new TypeError('Expected a validated document')
    }

    Object.freeze(this)
  }

  view(plan?: RenderPlan): RenderView {
    if (!plan) return (this.#defaultView ??= new RenderView(this))

    return new RenderView(this, plan)
  }

  readonly allowsUrl = (policy: Policy, destination: string): boolean => {
    this.#decisions ??= new WeakMap()
    let values = this.#decisions.get(policy)

    if (!values) {
      values = new Map()
      this.#decisions.set(policy, values)
    }

    const prior = values.get(destination)
    if (prior !== undefined) return prior

    const value = evaluateUrlPolicy(policy, destination)
    values.set(destination, value)
    return value
  }
}

/** A compiled projection keeps the original nodes and their ancestry. */
export class RenderView {
  readonly document: Document
  readonly roots: readonly Node[]
  readonly rootSeparator: string
  readonly allowsUrl: RenderSession['allowsUrl']
  readonly #omitted?: ReadonlySet<Node>
  readonly #children?: ReadonlyMap<Node, readonly Node[] | string>

  static isView(input: Document | RenderView): input is RenderView {
    return typeof input === 'object' && input !== null && #children in input
  }

  constructor(
    session: RenderSession,
    { roots, rootSeparator = '', changes = [] }: RenderPlan = {}
  ) {
    const { document } = session
    if (typeof rootSeparator !== 'string') {
      throw new TypeError('Root separator must be a string')
    }

    this.document = document
    this.rootSeparator = rootSeparator
    this.allowsUrl = session.allowsUrl

    const selected =
      roots === undefined
        ? document.children
        : Object.freeze(
            Array.from(roots, node => {
              document.indexOf(node)
              return node
            })
          )

    if (changes.length) {
      const { omitted, children } = project(document, changes)
      this.#omitted = omitted
      this.#children = children
    }

    const omitted = this.#omitted
    this.roots = omitted?.size
      ? Object.freeze(selected.filter(node => !omitted.has(node)))
      : selected

    Object.freeze(this)
  }

  isOmitted(node: Node) {
    this.document.indexOf(node)
    return this.#omitted?.has(node) ?? false
  }

  readonly visibleChildren = (node: Node): readonly Node[] | string => {
    this.document.indexOf(node)
    return this.#children?.get(node) ?? node.children
  }
}

function project(document: Document, changes: readonly RenderChange[]) {
  const omitted = new Set<Node>()
  const children = new Map<Node, readonly Node[] | string>()
  const parents = new Set<Node>()

  for (const change of changes) {
    const { node, kind } = change
    document.indexOf(node)

    if (omitted.has(node) || children.has(node)) {
      throw new TypeError('Duplicate render change for one node')
    }

    if (kind === 'omit') {
      omitted.add(node)
      const parent = document.parentOf(node)
      if (parent) parents.add(parent)
    } else if (kind === 'replaceChildren') {
      const { text } = change
      if (typeof text !== 'string') {
        throw new TypeError('Child text must be a string')
      }

      children.set(node, text)
    } else {
      throw new TypeError('Unknown render change')
    }
  }

  for (const parent of parents) {
    if (!children.has(parent)) {
      children.set(
        parent,
        Object.freeze(parent.children.filter(node => !omitted.has(node)))
      )
    }
  }

  return { omitted, children }
}
