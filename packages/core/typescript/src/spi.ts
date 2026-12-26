import type { NodeVariant, Span } from './ast.js'
import { Document, type DocumentLimits } from './document.js'
import type { FlatInput } from './document/snapshot.js'
import { type DocumentSchema, selectSchema } from './schema.js'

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

/** Validate decoded input and share ownership with an existing snapshot. */
export function createDocument<Variant extends NodeVariant>({
  input,
  schema,
  limits
}: {
  readonly input: DocumentInput
  readonly schema: DocumentSchema<Variant>
  readonly limits?: Readonly<DocumentLimits> | undefined
}): Document<Variant> {
  if (schema === undefined) throw new TypeError('Expected a document schema')

  if (input instanceof Document) return input[selectSchema](schema, limits)

  return new Document(input, { schema, limits })
}
