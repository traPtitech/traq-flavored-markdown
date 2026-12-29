import {
  type Document,
  type DocumentLimits,
  DocumentValidationError,
  documentLimits
} from '@traq-flavored-markdown/core'
import { FlatInput, type FlatRecord } from '@traq-flavored-markdown/core/spi'
import { ByteBudget } from '@traq-flavored-markdown/core/validation'

import {
  external,
  header,
  magic,
  record,
  root,
  sourceText
} from '../../generated/frame.js'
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
  const payloadEnd = base + header.payload(view)
  const sourceLength = header.source(view)
  const sourceEnd = payloadEnd + (sourceLength === external ? 0 : sourceLength)

  if (
    sourceEnd !== bytes.length ||
    (count === 0 && header.payload(view) !== 0)
  ) {
    return invalid()
  }

  const records: FlatRecord[] = []
  const input = new FlatInput(
    sourceLength === external
      ? original
      : decoder.decode(bytes.subarray(payloadEnd, sourceEnd)),
    records
  )
  const source = FlatInput.sourceText(input)

  if (source.text !== original || source.byteLength > limits.sourceBytes) {
    return invalid()
  }

  let offset = base
  const budget = new ByteBudget(limits.payloadBytes, invalid)

  for (let i = 0; i < count; i++) {
    const at = header.size + i * record.size
    const { name: kind, codec } =
      layout.kinds[record.kind(view, at)] ?? invalid()
    const parent = record.parent(view, at)
    const end = record.end(view, at)
    const flags = record.flags(view, at)
    const span = {
      start: record.startByte(view, at),
      end: record.endByte(view, at)
    }

    const next =
      i + 1 === count
        ? payloadEnd
        : base + record.offset(view, at + record.size)

    if (
      base + record.offset(view, at) !== offset ||
      next < offset ||
      next > payloadEnd
    ) {
      return invalid()
    }

    let data: unknown

    if (
      flags === sourceText &&
      layout.sourceText &&
      kind === layout.sourceText.kind
    ) {
      if (next !== offset) return invalid()
      budget.reserve(span.end - span.start)
      data = { [layout.sourceText.field]: source.slice(span) }
    } else if (flags === 0) {
      const input = new Reader(bytes.subarray(offset, next), budget)
      data = codec.read(input)
      input.finish()
    } else return invalid()

    records.push({
      node: { kind, span, data },
      parent: parent === root ? -1 : parent,
      end
    })
    offset = next
  }

  return input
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
  const w = new Writer(base, limits.inputBytes, budget)

  for (let id = 0; id < count; id++) {
    const node = document.nodeAt(id)
    const kind = layout.ids.get(node.kind) ?? invalid()
    const parent = document.parentOf(node)
    const at = header.size + id * record.size
    const offset = w.offset - base
    const { span, data } = node
    let flags = 0

    if (
      layout.sourceText &&
      node.kind === layout.sourceText.kind &&
      data &&
      typeof data === 'object' &&
      Object.hasOwn(data, layout.sourceText.field) &&
      (data as Record<string, unknown>)[layout.sourceText.field] ===
        document.source.slice(span) &&
      Object.keys(data).length === 1
    ) {
      budget.reserve(span.end - span.start)
      flags = sourceText
    } else {
      layout.kinds[kind]!.codec.write(w, data)
    }

    const view = new DataView(w.bytes.buffer, at, record.size)
    record.setKind(view, kind)
    record.setParent(view, parent ? document.indexOf(parent) : root)
    record.setEnd(view, document.subtreeEnd(node))
    record.setFlags(view, flags)
    record.setStartByte(view, span.start)
    record.setEndByte(view, span.end)
    record.setOffset(view, offset)
  }

  const length = w.offset - base
  w.append(document.source.bytes())

  const view = new DataView(w.bytes.buffer)
  header.setMagic(view, magic)
  header.setCount(view, count)
  header.setPayload(view, length)
  header.setSource(view, document.source.byteLength)

  return w.bytes.slice(0, w.offset)
}
