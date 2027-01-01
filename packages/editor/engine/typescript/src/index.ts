export { createEditor } from './createEditor.js'
export {
  type CreateEditorOptions,
  type EditorConfig,
  type EditorKeymap,
  type EditorSuggestions,
  createEditorConfig,
  createKeymap,
  createSuggestions
} from './config.js'
export { createClipboard, type EditorClipboard } from './clipboard.js'
export { selection } from './selection.js'
export {
  modes,
  type Editor,
  type EditorErrorEvent,
  type EditorMode,
  type EditorMount,
  type EditorMountOptions
} from './lifecycle.js'
export type {
  EditorRange,
  EditorReferences,
  InputPart,
  InsertionPart,
  ProjectedRange,
  ReferenceCodec,
  ReferenceMatch,
  ReferenceReplacement,
  StoredPart,
  StoredRange
} from '@traq-flavored-markdown/editor-core'

export type * from './commands.js'
export type * from './state.js'
export type * from './suggestions.js'
export {
  referencePlaceholder,
  partsToProjectedText,
  partsToDisplayText
} from './projection.js'
