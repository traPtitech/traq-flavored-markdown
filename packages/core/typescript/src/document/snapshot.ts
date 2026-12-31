import { JsonBoundaryError, JsonTraversal } from '../bounded-json.js'
import { type FixedStrings, fixedByteLength } from '../checks.js'
import { DocumentValidationError } from '../errors.js'
import { documentLimits } from '../generated/limits.js'
import { SourceText } from '../source.js'
import type { Node, NodeVariant, Span } from '../tree.js'
import { type DecodedDocument, FlatInput, type NodeInput } from './input.js'
import {
  type DocumentLimits,
  limitExceeded,
  readDocumentLimits
} from './limits.js'
import {
  type InputSpan,
  type SiblingReader,
  readDocumentInput
} from './readers.js'

export type Location<Variant extends NodeVariant = NodeVariant> = {
  readonly ancestors: readonly Node<Variant>[]
  readonly index: number
  readonly path: string
}

interface BuildingRecord {
  readonly node: Node
  readonly parent: number
  readonly index: number
  end: number
}

export type SnapshotRecord = Readonly<BuildingRecord>

export function nodePathAt(records: readonly SnapshotRecord[], id: number) {
  let path = ''

  while (id >= 0) {
    const record = records[id]!
    path = '.children[' + record.index + ']' + path
    id = record.parent
  }

  return '$' + path
}

export function positionAt(records: readonly SnapshotRecord[], id: number) {
  const record = records[id]!
  const ancestors: Node[] = []

  for (let parent = record.parent; parent >= 0;) {
    const ancestor = records[parent]!
    ancestors.push(ancestor.node)
    parent = ancestor.parent
  }

  return { ancestors: Object.freeze(ancestors.reverse()), index: record.index }
}

function payloadFailure(
  cause: unknown,
  span: Readonly<Span>,
  limits: { bytes: number; depth: number; values: number }
): never {
  if (!(cause instanceof JsonBoundaryError)) throw cause

  const detail = { path: cause.path, span, cause }
  const { reason } = cause

  if (reason === 'bytes') {
    limitExceeded('payload_bytes', limits.bytes, undefined, detail)
  }

  if (reason === 'depth' || reason === 'values') {
    throw new DocumentValidationError(cause.message, {
      ...detail,
      resource: `payload_${reason}`,
      limit: limits[reason]
    })
  }

  throw new DocumentValidationError(cause.message, detail)
}

function snapshotSource(
  document: DecodedDocument,
  source: string,
  limit: number
) {
  let text: SourceText | undefined

  if (source.length <= limit) {
    try {
      text =
        document instanceof FlatInput
          ? FlatInput.sourceText(document, source)
          : new SourceText(source)
    } catch (cause) {
      throw new DocumentValidationError('Text contains an unpaired surrogate', {
        path: '$.source',
        cause
      })
    }
  }

  if (!text || text.byteLength > limit) {
    limitExceeded('source_bytes', limit, text?.byteLength)
  }

  return text
}

interface Siblings {
  readonly reader: SiblingReader
  readonly parent: number
  readonly path: string
  readonly children: Node[]
  readonly end: number
  previousEnd: number
}

function hasNumericBounds(input: InputSpan): input is Span {
  return typeof input.start === 'number' && typeof input.end === 'number'
}

function snapshotSpan(
  input: InputSpan,
  path: string,
  siblings: Siblings,
  source: SourceText
): Readonly<Span> {
  if (
    !hasNumericBounds(input) ||
    input.start < siblings.previousEnd ||
    input.end < input.start ||
    input.end > siblings.end ||
    !source.isBoundary(input.start) ||
    !source.isBoundary(input.end)
  ) {
    throw new DocumentValidationError('Invalid document span', { path })
  }

  return Object.freeze(input)
}

export interface DocumentSnapshot {
  readonly source: SourceText
  readonly children: readonly Node[]
  readonly records: readonly SnapshotRecord[]
  readonly ids: Pick<WeakMap<NodeInput, number>, 'get'>
  readonly depth: number
  readonly payloadBytes: number
  readonly untypedPayloadBytes: number
}

export function snapshotDocument(
  document: DecodedDocument,
  limits: Readonly<DocumentLimits>,
  fixedByKind: ReadonlyMap<string, FixedStrings>
): DocumentSnapshot {
  const bound = readDocumentLimits(limits)
  const input = readDocumentInput(document)
  const source = snapshotSource(document, input.source, bound.sourceBytes)
  const ids = new WeakMap<object, number>()
  const records: BuildingRecord[] = []

  const payloadLimits = {
    bytes: bound.payloadBytes,
    depth: documentLimits.depth,
    values: Math.max(documentLimits.payloadBytes, bound.payloadBytes)
  }
  const payloads = new JsonTraversal(payloadLimits, 'payload')

  const stack: Siblings[] = []
  const empty: Node[] = []
  Object.freeze(empty)
  let remainingNodes = bound.nodes
  let depth = 0

  function enter(
    reader: SiblingReader | undefined,
    parent: number,
    path: string,
    span: Readonly<Span>
  ): readonly Node[] {
    if (!reader) return empty

    if (reader.reservation > remainingNodes) {
      const actual = bound.nodes - remainingNodes + reader.reservation
      limitExceeded(
        'nodes',
        bound.nodes,
        actual,
        parent < 0 ? undefined : { path, span }
      )
    }

    remainingNodes -= reader.reservation
    const children: Node[] = []

    stack.push({
      reader,
      parent,
      path,
      children,
      previousEnd: span.start,
      end: span.end
    })

    depth = Math.max(depth, stack.length)
    return children
  }

  const roots = enter(input.roots, -1, '$', {
    start: 0,
    end: source.byteLength
  })

  while (stack.length) {
    const siblings = stack[stack.length - 1]!
    const { reader, parent, children } = siblings
    const index = children.length
    const id = records.length
    const path = `${siblings.path}.children[${index}]`
    const next = reader.read(path, index, id, parent)

    if (!next) {
      Object.freeze(children)
      if (parent >= 0) records[parent]!.end = id

      stack.pop()
      continue
    }

    if (stack.length > bound.depth) {
      limitExceeded('depth', bound.depth, stack.length, {
        path,
        span: hasNumericBounds(next.span) ? next.span : undefined
      })
    }

    const { identity, kind } = next
    if (typeof kind !== 'string') {
      throw new DocumentValidationError('Invalid document node', { path })
    }

    if (!kind.isWellFormed()) {
      throw new DocumentValidationError('Text contains an unpaired surrogate', {
        path: path + '.kind'
      })
    }

    const span = snapshotSpan(next.span, path + '.span', siblings, source)
    siblings.previousEnd = span.end

    if (ids.has(identity)) {
      throw new DocumentValidationError('Document nodes must form a tree', {
        path,
        span
      })
    }

    let data: unknown

    try {
      const rule = fixedByKind.get(kind)
      data = payloads.read(next.data, path + '.data', rule)
    } catch (cause) {
      payloadFailure(cause, span, payloadLimits)
    }

    const snapshot = Object.freeze({
      kind,
      span,
      data,
      children: enter(next.children, id, path, span)
    }) as Node

    ids.set(identity, id)
    ids.set(snapshot, id)
    records.push({ node: snapshot, parent, end: id + 1, index })
    children.push(snapshot)
  }

  return {
    children: roots,
    depth,
    payloadBytes: payloads.byteLength,
    untypedPayloadBytes: payloads.byteLength + payloads.fixedBytes,
    source,
    ids,
    records
  }
}

export function snapshotForSchema(
  snapshot: DocumentSnapshot,
  fixedByKind: ReadonlyMap<string, FixedStrings>
): DocumentSnapshot {
  let payloadBytes = snapshot.untypedPayloadBytes

  for (const { node } of snapshot.records) {
    const rule = fixedByKind.get(node.kind)
    if (rule) payloadBytes -= fixedByteLength(node.data, rule)
  }

  return snapshot.payloadBytes === payloadBytes
    ? snapshot
    : { ...snapshot, payloadBytes }
}

export function checkSnapshotLimits(
  snapshot: DocumentSnapshot,
  limits: Readonly<DocumentLimits>
) {
  const bound = readDocumentLimits(limits)
  const { source, records, payloadBytes, depth } = snapshot

  if (source.byteLength > bound.sourceBytes) {
    limitExceeded('source_bytes', bound.sourceBytes, source.byteLength)
  }

  if (records.length > bound.nodes) {
    limitExceeded('nodes', bound.nodes, records.length)
  }

  if (depth > bound.depth) {
    limitExceeded('depth', bound.depth, depth)
  }

  if (payloadBytes > bound.payloadBytes) {
    limitExceeded('payload_bytes', bound.payloadBytes, payloadBytes)
  }
}
