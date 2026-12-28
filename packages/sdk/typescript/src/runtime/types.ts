import type {
  Document,
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core'

import type { Runtime } from './api.js'

export type WasmExports = Readonly<
  Record<
    string,
    {
      readonly params: readonly 'i32'[]
      readonly results: readonly 'i32'[]
    }
  >
>

/** A host binding registers the exports for a named extension contract. */
export interface WasmExtension {
  readonly name: string
  readonly id: string
  readonly exports: WasmExports
}

export interface RuntimeOptions {
  /** Pin a profile's complete Wasm contract when loading its bindings. */
  readonly expectedContractId?: string
  readonly extensions?: readonly WasmExtension[]
}

export type WasmInput = 'text' | 'json' | 'document'

export interface WasmOperation<Input extends WasmInput = WasmInput> {
  readonly name: string
  readonly export: string
  readonly input: Input
  readonly params: readonly 'i32'[]
}

export type WasmRequest<Input extends WasmInput> = Input extends 'text'
  ? string
  : Input extends 'document'
    ? Document
    : unknown

export type WasmArguments<Params extends readonly 'i32'[]> = {
  -readonly [K in keyof Params]: number
}

export interface WasmSession {
  checkOpen(operation: string): void
  call<Op extends WasmOperation, Result>(
    operation: Op,
    input: WasmRequest<Op['input']>,
    decode: (value: unknown) => Result,
    ...params: WasmArguments<Op['params']>
  ): Result
  dispose(): void
}

export interface RuntimeImplementation<
  V extends NodeVariant = NodeVariant
> extends Runtime {
  readonly schema: DocumentSchema<V>
  supportsExtension(extension: Pick<WasmExtension, 'name' | 'id'>): boolean
  openExtension(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    configure: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown
  ): WasmSession
}
