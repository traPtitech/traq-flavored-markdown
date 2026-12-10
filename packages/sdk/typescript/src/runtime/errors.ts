import type { ErrorCode, ParsePhase, WireError } from '../generated/abi.js'

export type MarkdownErrorCode =
  ErrorCode | 'disposed' | 'transport_error' | 'contract_mismatch'

type ErrorDetail<C extends MarkdownErrorCode> = Omit<
  WireError,
  'code' | 'resource'
> &
  (
    | { code: 'resource_limit'; resource: string }
    | { code: Exclude<C, 'resource_limit'>; resource?: string | null }
  )

export type WireFailure = ErrorDetail<ErrorCode>

export function hasValidErrorDetail(value: WireError): value is WireFailure {
  return value.code !== 'resource_limit' || typeof value.resource === 'string'
}

/** A request error leaves its instance usable; transport errors dispose it. */
export class MarkdownError extends Error {
  readonly #detail: ErrorDetail<MarkdownErrorCode>
  readonly code: MarkdownErrorCode
  readonly operation?: string | undefined
  readonly resource?: string | undefined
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
    this.path = detail.path ?? undefined
    this.offset = detail.offset ?? undefined
    this.span = detail.span ? Object.freeze({ ...detail.span }) : undefined
    this.phase = detail.phase ?? undefined
    this.rule = detail.rule ?? undefined
    this.payloadType = detail.payloadType ?? undefined
    this.#detail = Object.freeze({
      ...detail,
      ...(this.span ? { span: this.span } : {})
    })
  }

  withOperation(operation: string): MarkdownError {
    return new MarkdownError(this.#detail, operation, this)
  }
}
