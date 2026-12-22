import type { Document, NodeVariant } from '@traq-flavored-markdown/core'
import { object } from '@traq-flavored-markdown/core/validation'

import { MarkdownError } from './errors.js'
import { checkInputBytes } from './transport.js'
import type {
  NativeOutput,
  Outputs,
  ProcessResult,
  Runtime,
  WasmExtension,
  WasmOperation
} from './types.js'

type BatchOperation = WasmOperation<'json'> & {
  readonly params: readonly ['i32']
}

interface WasmProjection<T> {
  extension: Pick<WasmExtension, 'name' | 'id'>
  operation: BatchOperation
  request: unknown
  runtime?: Runtime
  decode(value: unknown, source: string): T
  check?(): void
}

export interface ParserSession<V extends NodeVariant> {
  readonly runtime: Runtime<V>
  readonly sourceBytes: number
  parse(source: string, mode: number): Document<V>
  project<T>(
    projection: Pick<WasmProjection<unknown>, 'extension' | 'operation'>,
    request: unknown,
    decode: (value: unknown) => T,
    mode: number
  ): T
  decodeDocument(value: unknown): Document<V>
}

const projections = new WeakMap<object, WasmProjection<unknown>>()

export function nativeOutput<T>(projection: WasmProjection<T>): NativeOutput<T>
export function nativeOutput<T>(
  projection: WasmProjection<T>,
  direct: (document: Document) => T
): (document: Document) => T
export function nativeOutput<T>(
  projection: WasmProjection<T>,
  direct?: (document: Document) => T
) {
  const output = direct ?? (Object.freeze({}) as NativeOutput<T>)
  projections.set(output, projection)

  return output
}

export function processSource<V extends NodeVariant, O extends Outputs<V>>(
  session: ParserSession<V>,
  source: string,
  mode: number,
  outputs: O
): ProcessResult<O> {
  const native: { key: string; projection: WasmProjection<unknown> }[] = []
  const host: { key: string; consume: (document: Document<V>) => unknown }[] =
    []

  for (const key of Reflect.ownKeys(outputs)) {
    if (
      typeof key !== 'string' ||
      !Object.prototype.propertyIsEnumerable.call(outputs, key)
    ) {
      throw new TypeError('Expected enumerable string output names')
    }

    const consume = outputs[key]
    if (!consume) throw new TypeError('Invalid output: ' + key)
    const projection = projections.get(consume)

    if (projection) native.push({ key, projection })
    else if (typeof consume === 'function') host.push({ key, consume })
    else throw new TypeError('Invalid output: ' + key)
  }

  const results = new Map<string, unknown>()
  const first = native[0]?.projection
  let document: Document<V> | undefined
  const needsAst = host.length > 0

  if (first) {
    for (const { projection } of native) {
      projection.check?.()

      if (
        (projection.runtime && projection.runtime !== session.runtime) ||
        projection.extension.name !== first.extension.name ||
        projection.extension.id !== first.extension.id ||
        projection.operation.export !== first.operation.export
      ) {
        throw new MarkdownError(
          {
            code: 'invalid_request',
            message: 'Incompatible document projections'
          },
          first.operation.name
        )
      }
    }

    checkSource(source, first.operation.name, session.sourceBytes)
    document = session.project(
      first,
      {
        source,
        ast: needsAst,
        jobs: native.map(({ projection }) => projection.request)
      },
      value => {
        if (
          !object(value) ||
          !Array.isArray(value.results) ||
          value.results.length !== native.length ||
          Object.hasOwn(value, 'document') !== needsAst ||
          Object.keys(value).length !== (needsAst ? 2 : 1)
        ) {
          throw new TypeError('Malformed Wasm document projections')
        }

        for (const [index, { key, projection }] of native.entries()) {
          results.set(key, projection.decode(value.results[index], source))
        }

        return needsAst ? session.decodeDocument(value.document) : undefined
      },
      mode
    )
  } else {
    if (!needsAst) throw new TypeError('Expected at least one output')
    document = session.parse(source, mode)
  }

  if (document) {
    for (const { key, consume } of host) {
      results.set(key, consume(document))
    }
  }

  return Object.fromEntries(results) as ProcessResult<O>
}

function checkSource(source: string, operation: string, sourceBytes: number) {
  if (typeof source !== 'string') {
    throw new MarkdownError(
      { code: 'invalid_request', message: 'Expected a text request' },
      operation
    )
  }

  checkInputBytes(source, operation, sourceBytes, 'source_bytes')
}
