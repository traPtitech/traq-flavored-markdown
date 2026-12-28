export type { DeepReadonly, Node, NodeVariant, Span } from './tree.js'

export type { Location } from './document/snapshot.js'
export { SourceText } from './source.js'
export type { SourceEdit } from './source.js'
export type { Document, SyntaxDocument } from './document.js'
export type {
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind,
  SyntaxSpan
} from './syntax.js'
export { documentLimits } from './generated/limits.js'
export type { DocumentLimits } from './document/limits.js'
export { createDocumentSchema, type DocumentSchema } from './schema.js'
export { DocumentValidationError, SourceEditError } from './errors.js'
export { defineNode } from './nodes.js'
export { definePlugin, defineVariant, type Plugin } from './plugin.js'
export type {
  NodeDefinition,
  DefinedNode,
  NodeRole,
  NodeStructure
} from './nodes.js'
