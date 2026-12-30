export * from './analysis.js'
export type * from './analysis/model.js'
export { createTextProjection, type TextProjection } from './projection.js'
export {
  assertEditorRange,
  isEditorRange,
  type EditorRange,
  type ProjectedRange,
  type StoredRange
} from './coordinates.js'
export type {
  SyntaxDocument,
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind
} from './syntax.js'

export type {
  MountablePreview,
  InlinePreviewEditing,
  MarkdownServices,
  SourceAnalysis,
  SourcePreview,
  SourceNode
} from './source.js'
export type { IndentOptions } from './operations.js'
export { planLineBreak, planIndent } from './operations.js'
export type {
  TextEdit,
  EditPlan,
  ListCompletion,
  LineBreakOptions
} from './operations.js'

export type { Document, Node } from '@traq-flavored-markdown/core'
export {
  referencePlaceholder,
  partsToProjectedText,
  partsToDisplayText,
  type InputPart,
  type InsertionPart,
  type StoredPart,
  type EditorReferences,
  type ReferenceCodec,
  type ReferenceMatch,
  type ReferenceReplacement
} from './references.js'
