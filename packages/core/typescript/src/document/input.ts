import { dataField } from '../boundary.js'
import { DocumentValidationError } from '../errors.js'
import { SourceText } from '../source.js'
import type { NodeVariant, Span } from '../tree.js'

export interface NodeInput extends NodeVariant {
  readonly span: Readonly<Span>
  readonly children?: readonly NodeInput[] | undefined
}

export interface DocumentTree {
  readonly source: string
  readonly children: readonly NodeInput[]
}

export interface FlatRecord {
  readonly node: NodeInput
  readonly parent: number
  readonly end: number
}

/** Preorder input supplied by a document codec. IDs belong to this snapshot. */
export class FlatInput {
  #text?: SourceText

  constructor(
    readonly source: string,
    readonly records: readonly FlatRecord[]
  ) {}

  // A codec can validate spans before the document snapshot takes ownership.
  static sourceText(input: FlatInput, source = input.source): SourceText {
    if (input.#text?.text !== source) input.#text = new SourceText(source)
    return input.#text
  }
}

export type DecodedDocument = DocumentTree | FlatInput

export function plainRecord(
  value: unknown,
  path: string,
  fields: readonly string[]
): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DocumentValidationError('Expected a JSON document object', {
      path
    })
  }

  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new DocumentValidationError('Expected a JSON document object', {
      path
    })
  }

  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue

    if (!fields.includes(key)) {
      throw new DocumentValidationError(
        'Unexpected document property: ' + key.slice(0, 80),
        { path }
      )
    }

    documentField(value, key, path)
  }
}

export function documentField(value: object, key: string, path = '$'): unknown {
  try {
    return dataField(value, key)
  } catch (cause) {
    throw new DocumentValidationError('JSON accessors are not supported', {
      path: path + '.' + key,
      cause
    })
  }
}
