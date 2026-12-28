export { Grammar } from './runtime/grammar.js'
export { combine, type AstOutput, type Output } from './runtime/output.js'
export type { SyntaxDocument } from './runtime/syntax.js'
export type { CompiledGrammar, Parser } from './runtime/compiled.js'
export type { Processor } from './runtime/processor.js'
export { MarkdownError } from './runtime/errors.js'
export type { MarkdownErrorCode } from './runtime/errors.js'
export type { ParsePhase } from './generated/abi.js'
export type {
  GrammarConfiguration,
  GrammarCatalog,
  CatalogGroupIndex,
  CatalogPluginIndex,
  CatalogRuleIndex,
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind,
  SyntaxSpan
} from './generated/protocol.js'
export type {
  Document,
  Node,
  NodeVariant,
  Plugin
} from '@traq-flavored-markdown/core'
