import { Document, type DocumentInput } from './document.js'
import type { DocumentLimits } from './document/limits.js'
import { type DocumentSchema, selectSchema } from './schema.js'
import type { NodeVariant } from './tree.js'

export * from './ast.js'
export {
  Document,
  type DocumentInput,
  type DocumentOptions,
  hasSyntax,
  syntaxOwner
} from './document.js'
export {
  type DocumentTree,
  FlatInput,
  type FlatRecord,
  type NodeInput
} from './document/input.js'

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
