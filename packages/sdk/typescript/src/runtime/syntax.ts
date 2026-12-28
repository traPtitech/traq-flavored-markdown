import type {
  SyntaxDocument as CoreSyntaxDocument,
  DocumentLimits,
  DocumentSchema,
  Node,
  NodeVariant,
  SourceSyntax,
  Span,
  SyntaxMarker
} from '@traq-flavored-markdown/core'
import {
  Document,
  type FlatInput,
  hasSyntax,
  syntaxOwner
} from '@traq-flavored-markdown/core/spi'
import { assertSyntaxMarker } from '@traq-flavored-markdown/core/validation'

import {
  type SyntaxSpan,
  type SourceSyntax as WireSourceSyntax,
  type SyntaxMarker as WireSyntaxMarker,
  isSyntaxRecords
} from '../generated/protocol.js'
import { MarkdownError } from './errors.js'

export type SyntaxDocument<V extends NodeVariant = NodeVariant> =
  CoreSyntaxDocument<V, SourceSyntax, SyntaxMarker>

interface SyntaxRecords {
  readonly nodes: readonly (SourceSyntax | null)[]
  readonly detached: readonly SyntaxMarker[]
}

class OwnedSyntaxDocument<V extends NodeVariant>
  extends Document<V>
  implements SyntaxDocument<V>
{
  readonly #syntax: SyntaxRecords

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

function snapshotSyntax(document: Document, input: unknown): SyntaxRecords {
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

  const marker = (input: WireSyntaxMarker): SyntaxMarker => {
    assertSyntaxMarker(input, source.byteLength)
    const spans = Object.freeze(Array.from(input.spans, span))

    const { kind } = input
    if (kind !== 'prefix') return Object.freeze({ kind, spans })

    return Object.freeze({
      kind,
      spans,
      columns: input.columns,
      text: input.text
    })
  }

  const facts = (
    input: WireSourceSyntax | null | undefined
  ): SourceSyntax | null => {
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
