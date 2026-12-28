/// <reference lib="esnext.disposable" preserve="true" />
import type {
  SyntaxDocument as CoreSyntaxDocument,
  Document,
  DocumentLimits,
  NodeVariant,
  SourceSyntax,
  SyntaxMarker
} from '@traq-flavored-markdown/core'
import type { Synchronous } from '@traq-flavored-markdown/core/validation'

import type { GrammarCatalog } from '../generated/protocol.js'
import type { Grammar } from './grammar.js'

export interface RuntimeCapabilities {
  readonly catalog: GrammarCatalog
  readonly limits: Readonly<DocumentLimits> & {
    readonly inputBytes: number
    readonly outputBytes: number
    readonly memoryBytes: number
  }
  readonly extensions: readonly string[]
}

export interface Runtime extends Disposable {
  readonly capabilities: RuntimeCapabilities
  compile(grammar: Grammar): CompiledGrammar
  prepare<T>(output: Output<T>): Processor<T>
  dispose(): void
}

export interface Parser<T> extends Disposable {
  parse(source: string): T
  parseInline(source: string): T
  dispose(): void
}

export interface CompiledGrammar extends Disposable {
  withOutput<T>(output: Output<T>): Parser<T>
  dispose(): void
}

export interface Processor<T> extends Disposable {
  process(document: Document): T
  dispose(): void
}

declare const result: unique symbol

export interface Output<T> {
  readonly [result]: T
  map<R>(transform: (value: T) => Synchronous<R>): Output<R>
}

export interface AstOutput<V extends NodeVariant> extends Output<Document<V>> {
  withSyntax(): Output<SyntaxDocument<V>>
}

export type SyntaxDocument<V extends NodeVariant = NodeVariant> =
  CoreSyntaxDocument<V, SourceSyntax, SyntaxMarker>
