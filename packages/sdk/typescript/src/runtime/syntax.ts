import type {
  SyntaxDocument as CoreSyntaxDocument,
  DeepReadonly,
  DocumentLimits,
  DocumentSchema,
  Node,
  NodeVariant,
  Span
} from '@traq-flavored-markdown/core'
import {
  Document,
  type FlatInput,
  hasSyntax,
  syntaxOwner
} from '@traq-flavored-markdown/core/spi'
import { utf8ByteLength } from '@traq-flavored-markdown/core/validation'

import {
  type SourceSyntax,
  type SyntaxMarker,
  type SyntaxRecords,
  type SyntaxSpan,
  isSyntaxRecords
} from '../generated/protocol.js'
import { MarkdownError } from './errors.js'

export type SyntaxDocument<V extends NodeVariant = NodeVariant> =
  CoreSyntaxDocument<V, DeepReadonly<SourceSyntax>, DeepReadonly<SyntaxMarker>>

class OwnedSyntaxDocument<V extends NodeVariant>
  extends Document<V>
  implements SyntaxDocument<V>
{
  readonly #syntax: DeepReadonly<SyntaxRecords>

  static owns(document: Document) {
    return #syntax in document
  }

  constructor(
    input: FlatInput,
    schema: DocumentSchema<V>,
    limits: Readonly<DocumentLimits>,
    syntax: unknown
  ) {
    super(input, { schema, limits })
    this.#syntax = snapshotSyntax(this, syntax)
  }

  get detachedMarkers() {
    return this.#syntax.detached
  }

  syntaxFor(node: Node) {
    return this.#syntax.nodes[this.indexOf(node)] ?? undefined
  }
}

export function requireSyntax(document: Document) {
  if (!hasSyntax(document)) {
    throw new MarkdownError({
      code: 'missing_syntax',
      message: 'Output requires a document with syntax'
    })
  }

  if (!OwnedSyntaxDocument.owns(syntaxOwner(document))) {
    throw new MarkdownError({
      code: 'invalid_document',
      message: 'Output requires syntax validated by this SDK'
    })
  }
}

export function createSyntaxDocument<V extends NodeVariant>(
  flat: FlatInput,
  schema: DocumentSchema<V>,
  limits: Readonly<DocumentLimits>,
  syntax: unknown
): SyntaxDocument<V> {
  return new OwnedSyntaxDocument(flat, schema, limits, syntax)
}

function snapshotSyntax(
  document: Document,
  input: unknown
): DeepReadonly<SyntaxRecords> {
  const fail = (): never => {
    throw new TypeError('Invalid syntax response')
  }

  if (!isSyntaxRecords(input) || input.nodes.length !== document.nodeCount) {
    return fail()
  }

  const source = document.source

  const span = (input: SyntaxSpan): Readonly<Span> => {
    source.assertSpan(input)
    return Object.freeze({ start: input.start, end: input.end })
  }

  const marker = (input: SyntaxMarker): DeepReadonly<SyntaxMarker> => {
    const columns = input.columns ?? undefined
    const text = input.text ?? undefined

    if (input.kind === 'prefix') {
      if (columns === undefined || text === undefined) return fail()
    } else if (
      Object.hasOwn(input, 'columns') ||
      Object.hasOwn(input, 'text')
    ) {
      return fail()
    }

    if (columns !== undefined && columns > source.byteLength * 4 + 4) {
      return fail()
    }

    if (text !== undefined && utf8ByteLength(text) > source.byteLength * 4) {
      return fail()
    }

    return Object.freeze({
      kind: input.kind,
      spans: Object.freeze(Array.from(input.spans, span)),
      ...(columns === undefined ? {} : { columns }),
      ...(text === undefined ? {} : { text })
    })
  }

  const facts = (
    input: SourceSyntax | null | undefined
  ): DeepReadonly<SourceSyntax> | null => {
    if (input === undefined) return fail()
    if (input === null) return null

    return Object.freeze({
      content: Object.freeze(Array.from(input.content, span)),
      markers: Object.freeze(Array.from(input.markers, marker))
    })
  }

  return Object.freeze({
    nodes: Object.freeze(Array.from(input.nodes, facts)),
    detached: Object.freeze(Array.from(input.detached, marker))
  })
}
