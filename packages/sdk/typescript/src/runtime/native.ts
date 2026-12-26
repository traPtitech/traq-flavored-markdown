import type { Document, FlatInput } from '@traq-flavored-markdown/core/spi'

import { ParseReply } from './binary/reply.js'
import { MarkdownError } from './errors.js'
import { type Output, defineOutput } from './output.js'
import type { Runtime, WasmExtension, WasmOperation } from './types.js'

interface PreparedOperations {
  prepareParser: WasmOperation<'json'> & { readonly params: readonly ['i32'] }
  parsePrepared: WasmOperation<'text'> & {
    readonly params: readonly ['i32', 'i32']
  }
  dropParser: WasmOperation<'text'> & { readonly params: readonly ['i32'] }
  configureProcessor: WasmOperation<'json'> & { readonly params: readonly [] }
  process: WasmOperation<'document'> & { readonly params: readonly [] }
}

export interface WasmProjection<T> {
  extension: Pick<WasmExtension, 'name' | 'id'>
  operations: PreparedOperations
  request: unknown
  runtime?: Runtime
  decode(value: unknown, source: string): T
  check?(): void
}

export function nativeOutput<T>(projection: WasmProjection<T>): Output<T>
export function nativeOutput<T, Methods extends object>(
  projection: WasmProjection<T>,
  methods: Methods
): Output<T> & Methods
export function nativeOutput<T>(
  projection: WasmProjection<T>,
  methods: object = {}
) {
  return defineOutput<T, object>({ kind: 'native', projection }, methods)
}

export interface OutputSession {
  runtime: Runtime
  requireExtensionExport(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    operation: WasmOperation
  ): void
}

export function prepareJobs(
  session: OutputSession,
  native: readonly WasmProjection<unknown>[],
  required: readonly (keyof PreparedOperations)[]
) {
  const { extension, operations } = native[0]!

  for (const job of native) {
    job.check?.()
    if (
      (job.runtime && job.runtime !== session.runtime) ||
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

  for (const key of required) {
    session.requireExtensionExport(extension, operations[key])
  }

  return { extension, operations, jobs: native.map(job => job.request) }
}

export interface Results {
  values: unknown[]
  document?: Document | undefined
}

export function decodeProjections(
  value: unknown,
  source: string,
  native: readonly WasmProjection<unknown>[],
  requested?: {
    syntax: boolean
    decode(input: FlatInput, syntax: unknown): Document
  }
): Results {
  if (
    !(value instanceof ParseReply) ||
    Boolean(value.document) !== Boolean(requested) ||
    Boolean(value.syntax) !== Boolean(requested?.syntax) ||
    (native.length
      ? value.results?.length !== native.length
      : value.results !== undefined)
  ) {
    throw new TypeError('Malformed Wasm output reply')
  }

  const document = requested?.decode(value.document!, value.syntax)
  const values = native.map((job, index) =>
    job.decode(value.results![index], source)
  )

  return { values, document }
}
