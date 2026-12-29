import type { DocumentLimits } from '@traq-flavored-markdown/core'
import type { FlatInput } from '@traq-flavored-markdown/core/spi'

import {
  markers as markerKinds,
  reply,
  replyMagic
} from '../../generated/frame.js'
import { readDocument } from './document.js'
import { Reader, decoder, invalid } from './io.js'
import type { Layout } from './layout.js'

function readSyntax(bytes: Uint8Array, count: number) {
  const r = new Reader(bytes)
  const spans = () => r.array(() => ({ start: r.uint(), end: r.uint() }))
  const markers = () =>
    r.array(() => {
      const kind = markerKinds[r.byte()] ?? invalid()
      const ranges = spans()

      return kind === 'prefix'
        ? { kind, spans: ranges, columns: r.uint(), text: r.string() }
        : { kind, spans: ranges }
    })

  const nodes = Array.from({ length: count }, () =>
    r.boolean() ? { content: spans(), markers: markers() } : null
  )
  const detached = markers()
  r.finish()

  return { nodes, detached }
}

/** Only a decoded binary reply can satisfy a composite output request. */
export class ParseReply {
  constructor(
    readonly document: FlatInput | undefined,
    readonly syntax: ReturnType<typeof readSyntax> | undefined,
    readonly results: readonly unknown[] | undefined
  ) {}
}

export function readReply(
  bytes: Uint8Array,
  layout: Layout,
  original: string,
  limits: Readonly<DocumentLimits>
): ParseReply {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (bytes.length < reply.size || reply.magic(view) !== replyMagic) {
    throw new TypeError('Invalid TFMR header')
  }

  const documentEnd = reply.size + reply.document(view)
  const syntaxEnd = documentEnd + reply.syntax(view)

  if (
    syntaxEnd + reply.results(view) !== bytes.length ||
    (reply.syntax(view) && !reply.document(view)) ||
    (!reply.syntax(view) && !reply.results(view))
  ) {
    throw new TypeError('Invalid TFMR sections')
  }

  const document = reply.document(view)
    ? readDocument(
        bytes.subarray(reply.size, documentEnd),
        layout,
        original,
        limits
      )
    : undefined
  const syntax =
    document && reply.syntax(view)
      ? readSyntax(
          bytes.subarray(documentEnd, syntaxEnd),
          document.records.length
        )
      : undefined

  if (!reply.results(view)) return new ParseReply(document, syntax, undefined)

  const results: unknown = JSON.parse(decoder.decode(bytes.subarray(syntaxEnd)))
  if (!Array.isArray(results)) throw new TypeError('Expected TFMR result array')

  return new ParseReply(document, syntax, results)
}
