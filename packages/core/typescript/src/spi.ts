import type { NodeVariant, Span } from './ast.js'
import type { Document } from './document.js'
import type { FlatInput } from './document/snapshot.js'

export * from './ast.js'
export { Document, type DocumentOptions } from './document.js'
export { FlatInput, type FlatRecord } from './document/snapshot.js'

export interface NodeInput extends NodeVariant {
  readonly span: Readonly<Span>
  readonly children?: readonly NodeInput[] | undefined
}

export interface DocumentTree {
  readonly source: string
  readonly children: readonly NodeInput[]
}

export type DocumentInput = DocumentTree | Document | FlatInput
