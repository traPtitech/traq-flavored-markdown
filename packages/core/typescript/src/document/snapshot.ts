import type { Node, NodeVariant, Span } from '../ast.js'
import { utf8ByteLength } from '../boundary.js'
import { JsonBoundaryError, JsonSnapshot } from '../bounded-json.js'
import type { DocumentLimits } from '../document.js'
import { DocumentValidationError } from '../errors.js'
import { documentLimits } from '../generated/limits.js'
import { SourceText } from '../source.js'
import type { DocumentTree } from '../spi.js'
import {
  type FlatInput,
  type SiblingReader,
  documentField,
  plainRecord,
  readDocumentInput
} from './readers.js'

export { FlatInput, type FlatRecord } from './readers.js'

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

/** Materialize a path only for callers requesting a location or reporting a failure. */
export function locationAt(
  records: readonly SnapshotRecord[],
  id: number
): Location {
  const record = records[id]!
  const ancestors: Node[] = []
  let path = '.children[' + record.index + ']'

  for (let parent = record.parent; parent >= 0;) {
    const ancestor = records[parent]!
    ancestors.push(ancestor.node)
    path = '.children[' + ancestor.index + ']' + path
    parent = ancestor.parent
  }

  return Object.freeze({
    ancestors: Object.freeze(ancestors.reverse()),
    index: record.index,
    path: '$' + path
  })
}

function payloadFailure(
  cause: unknown,
  limits: { bytes: number; depth: number; values: number }
): never {
  if (!(cause instanceof JsonBoundaryError)) throw cause

  const detail = { path: cause.path, cause }
  const { reason } = cause

  if (reason === 'bytes' || reason === 'depth' || reason === 'values') {
    const message =
      reason === 'bytes'
        ? 'Document payload byte limit exceeded'
        : cause.message

    throw new DocumentValidationError(message, {
      ...detail,
      resource: `payload_${reason}`,
      limit: limits[reason]
    })
  }

  throw new DocumentValidationError(cause.message, detail)
}

export function readDocumentLimits(
  limits: Readonly<DocumentLimits>
): DocumentLimits {
  plainRecord(limits, '$.limits', [
    'sourceBytes',
    'payloadBytes',
    'nodes',
    'depth'
  ])

  const limit = (name: keyof DocumentLimits) => {
    const value = documentField(limits, name, '$.limits')
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0
    ) {
      throw new DocumentValidationError(
        'Document limits must be finite nonnegative integers',
        { path: '$.limits.' + name }
      )
    }

    return value
  }

  return {
    sourceBytes: limit('sourceBytes'),
    payloadBytes: limit('payloadBytes'),
    nodes: limit('nodes'),
    depth: limit('depth')
  }
}

function snapshotSource(source: string, limit: number) {
  try {
    const actual = source.length > limit ? undefined : utf8ByteLength(source)

    if (actual === undefined || actual > limit) {
      throw new DocumentValidationError('Document source byte limit', {
        path: '$.source',
        resource: 'source_bytes',
        limit,
        actual
      })
    }
  } catch (cause) {
    if (cause instanceof DocumentValidationError) throw cause

    throw new DocumentValidationError('Text contains an unpaired surrogate', {
      path: '$.source',
      cause
    })
  }

  return new SourceText(source)
}

interface Siblings {
  readonly reader: SiblingReader
  readonly parent: number
  readonly path: string
  readonly children: Node[]
  readonly end: number
  previousEnd: number
}

function snapshotSpan(
  input: unknown,
  path: string,
  siblings: Siblings,
  source: SourceText
): Readonly<Span> {
  plainRecord(input, path, ['start', 'end'])

  const start = documentField(input, 'start', path)
  const end = documentField(input, 'end', path)

  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    start < siblings.previousEnd ||
    end < start ||
    end > siblings.end ||
    !source.isBoundary(start) ||
    !source.isBoundary(end)
  ) {
    throw new DocumentValidationError('Invalid document span', { path })
  }

  return Object.freeze({ start, end })
}

export function snapshotDocument(
  document: DocumentTree | FlatInput,
  limits: Readonly<DocumentLimits>
) {
  const bound = readDocumentLimits(limits)
  const input = readDocumentInput(document)
  const source = snapshotSource(input.source, bound.sourceBytes)
  const ids = new WeakMap<object, number>()
  const records: BuildingRecord[] = []

  const payloadLimits = {
    bytes: bound.payloadBytes,
    depth: documentLimits.depth,
    values: Math.max(documentLimits.payloadBytes, bound.payloadBytes)
  }
  const payloads = new JsonSnapshot(payloadLimits)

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
  ) {
    if (!reader) return empty

    if (stack.length >= bound.depth) {
      throw new DocumentValidationError('Document depth limit', {
        path,
        resource: 'depth',
        limit: bound.depth,
        actual: stack.length + 1
      })
    }

    if (reader.reservation > remainingNodes) {
      throw new DocumentValidationError('Document node limit', {
        path,
        resource: 'nodes',
        limit: bound.nodes,
        actual: bound.nodes - remainingNodes + reader.reservation
      })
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

    const { node } = next
    const kind = documentField(node, 'kind', path)
    const originalSpan = documentField(node, 'span', path)
    if (
      typeof kind !== 'string' ||
      !Object.hasOwn(node, 'data') ||
      !originalSpan
    ) {
      throw new DocumentValidationError('Invalid document node', { path })
    }

    if (!kind.isWellFormed()) {
      throw new DocumentValidationError('Text contains an unpaired surrogate', {
        path: path + '.kind'
      })
    }

    const span = snapshotSpan(originalSpan, path + '.span', siblings, source)
    siblings.previousEnd = span.end

    if (ids.has(node)) {
      throw new DocumentValidationError('Document nodes must form a tree', {
        path
      })
    }

    let data: unknown

    try {
      data = payloads.snapshot(
        documentField(node, 'data', path),
        path + '.data'
      )
    } catch (cause) {
      payloadFailure(cause, payloadLimits)
    }

    const snapshot = Object.freeze({
      kind,
      span,
      data,
      children: enter(next.children, id, path, span)
    })

    ids.set(node, id)
    ids.set(snapshot, id)
    records.push({ node: snapshot, parent, end: id + 1, index })
    children.push(snapshot)
  }

  return {
    children: roots,
    depth,
    payloadBytes: payloads.byteLength,
    source,
    ids,
    records
  }
}
