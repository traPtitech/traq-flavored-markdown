import {
  type DocumentLimits,
  type DocumentSchema,
  DocumentValidationError
} from '@traq-flavored-markdown/core'
import { Document, createDocument } from '@traq-flavored-markdown/core/spi'
import { fields, object, string } from '@traq-flavored-markdown/core/validation'

import { isWireError } from '../generated/abi.js'
import { writeDocument } from './binary/document.js'
import {
  MarkdownError,
  type WireFailure,
  hasValidErrorDetail
} from './errors.js'
import { encodeRequest } from './json.js'
import type { WasmInput } from './types.js'
import type { RuntimeMetadata } from './wasm-instance.js'

interface DocumentRequest {
  document: Document
  encoded?: Uint8Array
}

export function createRequestCodecs(
  schema: DocumentSchema,
  { limits, layout }: RuntimeMetadata,
  snapshotLimits: Readonly<DocumentLimits>
) {
  const documentRequests = new WeakMap<Document, DocumentRequest>()

  function documentRequest(input: unknown): DocumentRequest {
    if (!(input instanceof Document)) {
      throw new DocumentValidationError('Expected a validated document')
    }

    const cached = documentRequests.get(input)
    if (cached) return cached

    const document = createDocument({ schema, input, limits: snapshotLimits })
    const request = { document }
    documentRequests.set(input, request)
    if (input !== document) documentRequests.set(document, request)
    return request
  }

  function encode(kind: WasmInput, input: unknown): string | Uint8Array {
    if (kind === 'text') {
      if (typeof input !== 'string') {
        throw new TypeError('Expected a text request')
      }

      return input
    }

    if (kind === 'json') return encodeRequest(input, limits.inputBytes)

    const request = documentRequest(input)
    if (request.encoded) return request.encoded

    try {
      request.encoded = writeDocument(request.document, layout, limits)
      return request.encoded
    } catch (cause) {
      if (cause instanceof DocumentValidationError) throw cause

      if (cause instanceof RangeError) {
        throw new MarkdownError({
          code: 'resource_limit',
          resource: 'input_bytes',
          limit: limits.inputBytes,
          message: 'input_bytes limit exceeded'
        })
      }

      throw new MarkdownError(
        { code: 'invalid_document', message: 'Invalid binary document' },
        undefined,
        cause
      )
    }
  }

  return {
    encode,
    validateDocument: (input: unknown) => documentRequest(input).document
  }
}

export function checkConfiguration(value: unknown, contractId: string) {
  if (!fields(value, { contractId: string })) {
    throw new TypeError('Malformed Wasm configuration reply')
  }

  if (value.contractId !== contractId) {
    throw new MarkdownError({
      code: 'contract_mismatch',
      message: 'Wasm instance has a different artifact contract'
    })
  }
}

export function decodeReply<Result>(
  reply: unknown,
  decode: (value: unknown) => Result
): { ok: Result } | { error: WireFailure } {
  if (!object(reply) || Object.keys(reply).length !== 1) {
    throw new Error('Malformed Wasm reply envelope')
  }

  if (Object.hasOwn(reply, 'error')) {
    if (!isWireError(reply.error) || !hasValidErrorDetail(reply.error)) {
      throw new Error('Malformed Wasm error')
    }

    return { error: reply.error }
  }

  if (!Object.hasOwn(reply, 'ok')) {
    throw new Error('Malformed Wasm reply envelope')
  }

  return { ok: decode(reply.ok) }
}
