/// <reference lib="esnext.disposable" preserve="true" />
import type {
  Document,
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core'

import type { GrammarCatalog } from '../generated/protocol.js'
import type { CompiledGrammar } from './compiled.js'
import type { Grammar } from './grammar.js'
import type { Output } from './output.js'
import type { Processor } from './processor.js'
import type { RuntimeMetadata } from './wasm-instance.js'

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

export interface Runtime<
  V extends NodeVariant = NodeVariant
> extends Disposable {
  readonly capabilities: {
    readonly catalog: GrammarCatalog
    readonly limits: RuntimeMetadata['limits']
    readonly extensions: readonly string[]
  }
  checkOpen(operation: string): void
  readonly schema: DocumentSchema<V>
  snapshotConfiguration(options: unknown): unknown
  compile(grammar: Grammar): CompiledGrammar
  prepare<T>(output: Output<T>): Processor<T>
  supportsExtension(extension: Pick<WasmExtension, 'name' | 'id'>): boolean
  openExtension(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    configure: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown
  ): WasmSession
  dispose(): void
}
