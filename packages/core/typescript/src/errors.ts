import type { Span } from './tree.js'

/** Invalid byte range or replacement in an ordered source edit sequence. */
export class SourceEditError extends TypeError {
  readonly operation = 'replace'
  readonly span: Readonly<Span> | undefined

  constructor(
    message: string,
    readonly code: 'invalid_edit' | 'invalid_utf8',
    readonly index: number,
    span?: Span
  ) {
    super(message)
    this.name = 'SourceEditError'
    this.span = span && Object.freeze({ start: span.start, end: span.end })
  }
}

type DocumentResource =
  | 'source_bytes'
  | 'nodes'
  | 'depth'
  | 'payload_bytes'
  | 'payload_depth'
  | 'payload_values'

type DocumentErrorDetails = {
  path?: string | undefined
  span?: Readonly<Span> | undefined
  cause?: unknown
} & (
  | { resource?: never; limit?: never; actual?: never }
  | { resource: DocumentResource; limit: number; actual?: number | undefined }
)

/** A document boundary failure, independent of any consumer or output format. */
export class DocumentValidationError extends TypeError {
  readonly code: 'invalid_document' | 'resource_limit'
  readonly path: string
  readonly nodePath: readonly number[] | undefined
  readonly span: Readonly<Span> | undefined
  readonly resource: DocumentResource | undefined
  readonly limit: number | undefined
  readonly actual: number | undefined

  constructor(
    message: string,
    {
      path = '$',
      span,
      resource,
      limit,
      actual,
      cause
    }: DocumentErrorDetails = {}
  ) {
    super(message, { cause })
    this.name = 'DocumentValidationError'
    this.code = resource ? 'resource_limit' : 'invalid_document'
    this.path = path
    this.nodePath = nodeIndices(path)
    this.span = span && Object.freeze({ start: span.start, end: span.end })
    this.resource = resource
    this.limit = limit
    this.actual = actual
  }
}

/** Only the leading tree path addresses nodes. Payload keys may contain the same text. */
function nodeIndices(path: string): readonly number[] | undefined {
  if (!path.startsWith('$.children[')) return undefined

  const child = /\.children\[(\d+)\]/y
  const indices: number[] = []
  child.lastIndex = 1

  for (let match = child.exec(path); match; match = child.exec(path)) {
    indices.push(Number(match[1]))
  }

  return indices.length ? Object.freeze(indices) : undefined
}
