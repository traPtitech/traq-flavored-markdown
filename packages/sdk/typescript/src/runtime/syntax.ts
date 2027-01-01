import type {
  Document,
  DocumentLimits,
  DocumentSchema,
  NodeVariant,
  SourceSyntax,
  SourceText,
  Span,
  SyntaxMarker
} from '@traq-flavored-markdown/core'
import {
  type FlatInput,
  createSyntaxProvider,
  hasSyntax
} from '@traq-flavored-markdown/core/spi'
import { assertSyntaxMarker } from '@traq-flavored-markdown/core/validation'

import {
  type SyntaxSpan,
  type SourceSyntax as WireSourceSyntax,
  type SyntaxMarker as WireSyntaxMarker,
  isSyntaxRecords
} from '../generated/protocol.js'
import type { SyntaxDocument } from './api.js'
import { MarkdownError } from './errors.js'

const provider = createSyntaxProvider()

export function requireSyntax(document: Document) {
  if (!hasSyntax(document)) {
    throw new MarkdownError({
      code: 'missing_syntax',
      message: 'Output requires a document with syntax'
    })
  }

  if (!provider.owns(document)) {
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
  return provider.create({ input: flat, schema, limits }, (source, count) =>
    snapshotSyntax(source, count, syntax)
  )
}

function* decodeEntries<T, U>(items: readonly T[], decode: (item: T) => U) {
  for (const item of items) yield decode(item)
}

function snapshotSyntax(source: SourceText, count: number, input: unknown) {
  const fail = (): never => {
    throw new TypeError('Invalid syntax response')
  }

  if (!isSyntaxRecords(input) || input.nodes.length !== count) {
    return fail()
  }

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

  return {
    nodes: decodeEntries(input.nodes, facts),
    detached: decodeEntries(input.detached, marker)
  }
}
