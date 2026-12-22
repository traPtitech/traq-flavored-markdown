/// <reference lib="esnext.disposable" preserve="true" />
import type {
  Document,
  DocumentSchema,
  NodeVariant
} from '@traq-flavored-markdown/core'

import type { GrammarCatalog } from '../generated/protocol.js'
import type { Grammar } from './grammar.js'
import type { ParsedSyntax } from './syntax.js'
import type { RuntimeMetadata } from './wasm-instance.js'

export type { ParsedSyntax } from './syntax.js'

declare const result: unique symbol
export type NativeOutput<T> = { readonly [result]: T }
export type Outputs<V extends NodeVariant> = Record<
  string,
  ((document: Document<V>) => unknown) | NativeOutput<unknown>
>
type OutputValue<T> =
  T extends NativeOutput<infer R>
    ? R
    : T extends (...args: never[]) => infer R
      ? R
      : never

export type ProcessResult<O> = { [K in keyof O]: OutputValue<O[K]> }

type NamedOutputs<O> = O & Record<Extract<keyof O, symbol>, never>

export interface Parser<
  V extends NodeVariant = NodeVariant
> extends Disposable {
  parse(source: string): Document<V>
  parseInline(source: string): Document<V>
  process<O extends Outputs<V>>(
    source: string,
    outputs: NamedOutputs<O>
  ): ProcessResult<O>
  processInline<O extends Outputs<V>>(
    source: string,
    outputs: NamedOutputs<O>
  ): ProcessResult<O>
  parseWithSyntax(source: string): ParsedSyntax<V>
  parseInlineWithSyntax(source: string): ParsedSyntax<V>
  dispose(): void
}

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
  createParser(grammar: Grammar): Parser<V>
  supportsExtension(extension: Pick<WasmExtension, 'name' | 'id'>): boolean
  openExtension(
    extension: Pick<WasmExtension, 'name' | 'id'>,
    configure: WasmOperation<'json'> & { readonly params: readonly [] },
    options: unknown
  ): WasmSession
  dispose(): void
}
