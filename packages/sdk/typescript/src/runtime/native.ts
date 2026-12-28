import type { Document, FlatInput } from '@traq-flavored-markdown/core/spi'

import { ParseReply } from './binary/reply.js'
import { MarkdownError, decodeOwned } from './errors.js'
import { type Output, defineOutput } from './output.js'
import type {
  Runtime,
  WasmExports,
  WasmExtension,
  WasmOperation
} from './types.js'

const roles = {
  prepareParser: { input: 'json', params: ['i32'], result: 'configuration' },
  parsePrepared: {
    input: 'text',
    params: ['i32', 'i32'],
    result: 'processing'
  },
  dropParser: { input: 'text', params: ['i32'], result: 'configuration' },
  configureProcessor: { input: 'json', params: [], result: 'configuration' },
  process: { input: 'document', params: [], result: 'processing' }
} as const

type PreparedOperations = {
  [K in keyof typeof roles]: WasmOperation & (typeof roles)[K]
}

export interface WasmProjection<T> {
  extension: Pick<WasmExtension, 'name' | 'id'>
  operations: PreparedOperations
  request: unknown
  decode(value: unknown, source: string): T
}

export function nativeOutput<T>(projection: WasmProjection<T>): Output<T> {
  return defineOutput<T, object>({ kind: 'native', projection }, {})
}

export interface OutputSession {
  runtime: Runtime
  requireExtensionExport(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    operation: WasmOperation
  ): WasmExports
}

export function prepareJobs(
  session: OutputSession,
  native: readonly WasmProjection<unknown>[],
  required: readonly (keyof PreparedOperations)[]
) {
  const { extension, operations } = native[0]!

  for (const job of native) {
    if (
      job.extension.name !== extension.name ||
      job.extension.id !== extension.id ||
      required.some(
        key =>
          !operations[key] ||
          job.operations[key]?.export !== operations[key].export
      )
    ) {
      throw new MarkdownError({
        code: 'invalid_request',
        message: 'Incompatible prepared output'
      })
    }
  }

  const seen = new Set<string>()

  for (const key of required) {
    const op = operations[key]
    const role = roles[key]
    const exports = session.requireExtensionExport(extension, op)
    const signature = exports[op.export]!

    if (
      seen.has(op.export) ||
      op.input !== role.input ||
      op.result !== role.result ||
      op.params.length !== role.params.length ||
      signature.params.length !== role.params.length ||
      signature.results.length !== 1
    ) {
      throw new MarkdownError(
        {
          code: 'invalid_request',
          message: 'Invalid output operation for ' + key
        },
        op.name
      )
    }

    seen.add(op.export)
  }

  return { extension, operations, jobs: native.map(job => job.request) }
}

export interface ProjectionReply {
  parts: readonly unknown[]
  document?: Document | undefined
}

export function readProjections(
  value: unknown,
  count: number,
  requested?: {
    syntax: boolean
    decode(input: FlatInput, syntax: unknown): Document
  }
): ProjectionReply {
  if (
    !(value instanceof ParseReply) ||
    Boolean(value.document) !== Boolean(requested) ||
    Boolean(value.syntax) !== Boolean(requested?.syntax) ||
    (count ? value.results?.length !== count : value.results !== undefined)
  ) {
    throw new TypeError('Malformed Wasm output reply')
  }

  const document = requested?.decode(value.document!, value.syntax)
  return { parts: value.results ?? [], document }
}

export function decodeProjections(
  operation: string,
  source: string,
  native: readonly WasmProjection<unknown>[],
  parts: readonly unknown[]
) {
  if (!native.length) return parts

  return decodeOwned(operation, () =>
    native.map((job, index) => job.decode(parts[index], source))
  )
}
