import type { Document, DocumentSchema } from '@traq-flavored-markdown/core'
import type { FlatInput } from '@traq-flavored-markdown/core/spi'
import {
  type Synchronous,
  assertSynchronous
} from '@traq-flavored-markdown/core/validation'

import { projectionRoles as roles } from '../generated/projection.js'
import type { Output } from './api.js'
import { ParseReply } from './binary/reply.js'
import { MarkdownError, decodeOwned } from './errors.js'
import { snapshotConfiguration } from './json.js'
import { defineOutput } from './output-plan.js'
import type { WasmExports, WasmExtension, WasmOperation } from './types.js'

type PreparedOperations = {
  [K in keyof typeof roles]: WasmOperation & (typeof roles)[K]
}

export interface WasmProjection<T> {
  extension: Pick<WasmExtension, 'name' | 'id'>
  operations: PreparedOperations
  request: unknown
  decode(value: unknown, source: string): Synchronous<T>
}

export function nativeOutput<T>(projection: WasmProjection<T>): Output<T> {
  const { extension, operations, request, decode } = projection
  const owned = {
    extension: { name: extension.name, id: extension.id },
    operations: structuredClone(operations),
    request: snapshotConfiguration(request),
    decode
  }

  return defineOutput<T, object>({ kind: 'native', projection: owned }, {})
}

export interface OutputSession {
  readonly schema: DocumentSchema
  requireExtensionExport(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    operation: WasmOperation
  ): WasmExports
}

function matchesParameters(actual: unknown, expected: readonly string[]) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    expected.every((type, index) => actual[index] === type)
  )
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
      job.extension.id !== extension.id
    ) {
      throw new MarkdownError({
        code: 'invalid_request',
        message: 'Incompatible prepared output'
      })
    }

    for (const key of required) {
      const op = job.operations[key]
      const role = roles[key]

      if (
        !op ||
        op.export !== operations[key].export ||
        op.input !== role.input ||
        op.result !== role.result ||
        !matchesParameters(op.params, role.params)
      ) {
        throw new MarkdownError(
          {
            code: 'invalid_request',
            message: 'Invalid output operation for ' + key
          },
          op?.name
        )
      }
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
      !matchesParameters(signature.params, role.params) ||
      signature.results.length !== 1 ||
      signature.results[0] !== 'i32'
    ) {
      throw new MarkdownError(
        {
          code: 'invalid_request',
          message: 'Invalid Wasm export for ' + key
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
    native.map((job, index) => {
      const value = job.decode(parts[index], source)
      assertSynchronous(value)
      return value
    })
  )
}
