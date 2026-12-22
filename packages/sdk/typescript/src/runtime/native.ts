import { type Output, defineOutput } from './output.js'
import type { Runtime, WasmExtension, WasmOperation } from './types.js'

interface PreparedOperations {
  prepareParser: WasmOperation<'json'> & { readonly params: readonly ['i32'] }
  parsePrepared: WasmOperation<'text'> & {
    readonly params: readonly ['i32', 'i32']
  }
  dropParser: WasmOperation<'text'> & { readonly params: readonly ['i32'] }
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
