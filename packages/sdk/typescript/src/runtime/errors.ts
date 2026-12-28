import type { ErrorCode, ParsePhase, WireError } from '../generated/abi.js'

export type MarkdownErrorCode =
  ErrorCode | 'disposed' | 'transport_error' | 'contract_mismatch'

type ErrorDetail<C extends MarkdownErrorCode> = Omit<
  WireError,
  'code' | 'resource' | 'limit' | 'actual' | 'nodePath' | 'span'
> & {
  nodePath?: readonly number[] | null | undefined
  span?: Readonly<{ start: number; end: number }> | null | undefined
  actual?: number | null | undefined
} & (
    | { code: 'resource_limit'; resource: string; limit: number }
    | {
        code: Exclude<C, 'resource_limit'>
        resource?: string | null
        limit?: number | null
      }
  )

export type WireFailure = WireError & ErrorDetail<ErrorCode>

export function hasValidErrorDetail(value: WireError): value is WireFailure {
  return (
    value.code !== 'resource_limit' ||
    (typeof value.resource === 'string' &&
      value.resource.length > 0 &&
      typeof value.limit === 'number')
  )
}

/** Attach the public operation at the runtime boundary, before invoking host callbacks. */
export function runOperation<T>(operation: string, run: () => T): T {
  try {
    return run()
  } catch (error) {
    if (error instanceof MarkdownError) throw error.withOperation(operation)
    throw error
  }
}

/** Extension code runs after the transport has accepted and released the reply. */
export function decodeOwned<T>(operation: string, decode: () => T): T {
  try {
    return decode()
  } catch (cause) {
    if (cause instanceof MarkdownError) throw cause.withOperation(operation)

    throw new MarkdownError(
      { code: 'transport_error', message: 'Unable to decode extension reply' },
      operation,
      cause
    )
  }
}

export class MarkdownError extends Error {
  readonly #detail: ErrorDetail<MarkdownErrorCode>
  readonly code: MarkdownErrorCode
  readonly operation?: string | undefined
  readonly resource?: string | undefined
  readonly limit?: number | undefined
  readonly actual?: number | undefined
  readonly nodePath?: readonly number[] | undefined
  readonly path?: string | undefined
  readonly offset?: number | undefined
  readonly span?: Readonly<{ start: number; end: number }> | undefined
  readonly phase?: ParsePhase | undefined
  readonly rule?: string | undefined
  readonly payloadType?: string | undefined

  constructor(
    detail: ErrorDetail<MarkdownErrorCode>,
    operation?: string,
    cause?: unknown
  ) {
    super('Markdown: ' + detail.message, { cause: cause ?? detail })
    this.name = 'MarkdownError'
    this.code = detail.code
    this.operation = operation
    this.resource = detail.resource ?? undefined
    this.limit = detail.limit ?? undefined
    this.actual = detail.actual ?? undefined
    this.nodePath = detail.nodePath
      ? Object.freeze([...detail.nodePath])
      : undefined
    this.path = detail.path ?? undefined
    this.offset = detail.offset ?? undefined
    this.span = detail.span ? Object.freeze({ ...detail.span }) : undefined
    this.phase = detail.phase ?? undefined
    this.rule = detail.rule ?? undefined
    this.payloadType = detail.payloadType ?? undefined
    this.#detail = Object.freeze({
      ...detail,
      ...(this.nodePath ? { nodePath: this.nodePath } : {}),
      ...(this.span ? { span: this.span } : {})
    })
  }

  withOperation(operation: string): MarkdownError {
    if (this.operation === operation) return this

    return new MarkdownError(this.#detail, operation, this)
  }
}
