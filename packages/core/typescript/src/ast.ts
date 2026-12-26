/** A half-open UTF-8 byte range in the original source. */
export interface Span {
  start: number
  end: number
}

export interface NodeVariant {
  kind: string
  data: unknown
}

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T

/** A read-only node with its original source range. */
export type Node<Kind extends NodeVariant = NodeVariant> =
  DeepReadonly<Kind> & {
    readonly span: Readonly<Span>
    readonly children: readonly Node<Kind>[]
  }

export type { Location } from './document/snapshot.js'
export { SourceText } from './source.js'
export type { SourceEdit } from './source.js'
export type { Document, SyntaxDocument } from './document.js'
export { documentLimits, type DocumentLimits } from './document.js'
export { createDocumentSchema, type DocumentSchema } from './schema.js'
export { DocumentValidationError, SourceEditError } from './errors.js'
export { defineNode } from './nodes.js'
export { definePlugin, defineVariant, type Plugin } from './plugin.js'
export type {
  NodeDefinition,
  DefinedNode,
  NodeRole,
  NodeStructure
} from './nodes.js'
