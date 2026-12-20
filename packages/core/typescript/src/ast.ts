import type { DocumentContext } from './document.js'
import type { FlatInput } from './document/snapshot.js'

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
    readonly children?: readonly Node<Kind>[] | undefined
  }

export interface Document<Kind extends NodeVariant = NodeVariant> {
  readonly source: string
  readonly children: readonly Node<Kind>[]
}

export type DocumentInput = Document | DocumentContext | FlatInput
export { FlatInput, type FlatRecord } from './document/snapshot.js'

export type { Location } from './document/snapshot.js'
export { SourceText } from './source.js'
export type { SourceEdit } from './source.js'
export { DocumentContext, documentLimits } from './document.js'
export type { DocumentLimits, DocumentOptions } from './document.js'
export {
  documentConsumer,
  isDeferredDocument,
  registerDocumentConsumer
} from './document-consumer.js'
export type {
  DeferredDocument,
  DocumentConsumer,
  ResultRef
} from './document-consumer.js'
export { DocumentSchema } from './schema.js'
export { DocumentValidationError } from './errors.js'
export { defineNode } from './nodes.js'
export type {
  NodeDefinition,
  DefinedNode,
  NodeRole,
  NodeStructure
} from './nodes.js'
