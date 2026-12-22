export * from './analysis.js'
export type { SyntaxDocument } from '@traq-flavored-markdown/sdk'
export type {
  SourceSyntax,
  SyntaxMarker,
  SyntaxMarkerKind
} from '@traq-flavored-markdown/sdk'

export type {
  InlinePreview,
  InlinePreviewEditing,
  MarkdownServices,
  SourceAnalysis,
  SourceNode
} from './source.js'
export type { IndentOptions } from './operations.js'
export { assertEditorRange, planLineBreak, planIndent } from './operations.js'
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
  type EditorReferences,
  type ReferenceCodec,
  type ReferenceMatch,
  type ReferenceReplacement
} from './references.js'
