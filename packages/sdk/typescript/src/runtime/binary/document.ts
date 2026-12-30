import {
  type Document,
  type DocumentLimits,
  DocumentValidationError,
  type Node,
  documentLimits
} from '@traq-flavored-markdown/core'
import { FlatInput } from '@traq-flavored-markdown/core/spi'
import { ByteBudget } from '@traq-flavored-markdown/core/validation'

import {
  external,
  header,
  magic,
  record,
  root,
  sourceText
} from '../../generated/frame.js'
import { MarkdownError } from '../errors.js'
import { Reader, Writer, decoder, invalid } from './io.js'
import type { Layout } from './layout.js'

export function readDocument(
  bytes: Uint8Array,
  layout: Layout,
  original: string,
  limits: Readonly<DocumentLimits> = documentLimits
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (bytes.length < header.size || header.magic(view) !== magic) {
    return invalid()
  }

  const count = header.count(view)
  if (count > limits.nodes) return invalid()

  const base = header.size + count * record.size
  const payloadLength = header.payload(view)
  const payloadEnd = base + payloadLength
  const sourceLength = header.source(view)
  const sourceEnd = payloadEnd + (sourceLength === external ? 0 : sourceLength)

  if (sourceEnd !== bytes.length || (count === 0 && payloadLength !== 0)) {
    return invalid()
  }

  const builder = FlatInput.builder(
    sourceLength === external
      ? original
      : decoder.decode(bytes.subarray(payloadEnd, sourceEnd))
  )
  const { source } = builder

  if (source.text !== original || source.byteLength > limits.sourceBytes) {
    return invalid()
  }

  if (count > 0 && record.offset(view, header.size) !== 0) return invalid()

  const budget = new ByteBudget(limits.payloadBytes, invalid)
  const payload = new Reader(bytes.subarray(base, payloadEnd), budget)

  for (let i = 0; i < count; i++) {
    const at = header.size + i * record.size
    const { name: kind, codec } =
      layout.kinds[record.kind(view, at)] ?? invalid()
    const parent = record.parent(view, at)
    const end = record.end(view, at)
    const flags = record.flags(view, at)
    const startByte = record.startByte(view, at)
    const endByte = record.endByte(view, at)

    payload.limitTo(
      i + 1 === count ? payloadLength : record.offset(view, at + record.size)
    )

    let data: unknown

    if (
      flags === sourceText &&
      layout.sourceText &&
      kind === layout.sourceText.kind
    ) {
      budget.reserve(endByte - startByte)
      data = {
        [layout.sourceText.field]: source.slice({
          start: startByte,
          end: endByte
        })
      }
    } else if (flags === 0) {
      data = codec.read(payload)
    } else return invalid()

    payload.finish()
    builder.append(
      parent === root ? -1 : parent,
      end,
      kind,
      startByte,
      endByte,
      data
    )
  }

  return builder.finish()
}

function writePayload(
  writer: Writer,
  layout: Layout,
  document: Document,
  node: Node,
  kind: number
) {
  const { data, span } = node
  const borrowed = layout.sourceText

  try {
    if (
      borrowed &&
      node.kind === borrowed.kind &&
      data &&
      typeof data === 'object' &&
      Object.hasOwn(data, borrowed.field) &&
      (data as Record<string, unknown>)[borrowed.field] ===
        document.source.slice(span) &&
      Object.keys(data).length === 1
    ) {
      writer.payload.reserve(span.end - span.start)
      return sourceText
    }

    layout.kinds[kind]!.codec.write(writer, data)
    return 0
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause

    const location = {
      path: document.location(node).path + '.data',
      span,
      cause
    }

    if (
      cause instanceof DocumentValidationError &&
      cause.resource &&
      cause.limit !== undefined
    ) {
      throw new DocumentValidationError(cause.message, {
        ...location,
        resource: cause.resource,
        limit: cause.limit,
        actual: cause.actual
      })
    }

    throw new DocumentValidationError(
      'Invalid payload for ' + node.kind,
      location
    )
  }
}

export function writeDocument(
  document: Document,
  layout: Layout,
  limits: { inputBytes: number; payloadBytes: number }
) {
  const count = document.nodeCount
  if (count > documentLimits.nodes) return invalid()

  const base = header.size + record.size * count
  const budget = new ByteBudget(
    limits.payloadBytes,
    () =>
      new DocumentValidationError('Document payload byte limit exceeded', {
        resource: 'payload_bytes',
        limit: limits.payloadBytes
      })
  )
  const writer = new Writer(base, limits.inputBytes, budget)

  for (let id = 0; id < count; id++) {
    const node = document.nodeAt(id)
    const kind = layout.ids.get(node.kind)
    if (kind === undefined) {
      throw new DocumentValidationError('Unknown node kind: ' + node.kind, {
        path: document.location(node).path + '.kind',
        span: node.span
      })
    }

    const parent = document.parentOf(node)
    const at = header.size + id * record.size
    const offset = writer.offset - base
    const { span } = node
    const flags = writePayload(writer, layout, document, node, kind)

    const { view } = writer
    record.setKind(view, kind, at)
    record.setParent(view, parent ? document.indexOf(parent) : root, at)
    record.setEnd(view, document.subtreeEnd(node), at)
    record.setFlags(view, flags, at)
    record.setStartByte(view, span.start, at)
    record.setEndByte(view, span.end, at)
    record.setOffset(view, offset, at)
  }

  const { view } = writer
  header.setMagic(view, magic)
  header.setCount(view, count)
  header.setPayload(view, writer.offset - base)
  header.setSource(view, document.source.byteLength)

  return writer.finishWithSource(document.source)
}
