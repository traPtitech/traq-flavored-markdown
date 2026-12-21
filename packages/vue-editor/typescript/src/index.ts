export { default as MarkdownEditor } from './MarkdownEditor.vue'
export { createEditorConfig } from './config.js'
export type {
  EditorClipboard,
  EditorConfig,
  EditorRange,
  EditorReferences,
  EditorSnapshot,
  EditorSuggestions,
  InputPart,
  InsertOptions,
  MarkdownEditorHandle,
  MarkdownServices,
  MarkdownLineBreakOptions,
  PastePlan,
  PreparePaste,
  ReferenceCodec,
  ReferenceReplacement,
  SuggestionItem,
  SuggestionQuery,
  SuggestionResult
} from './types.js'
export {
  referencePlaceholder,
  partsToProjectedText,
  partsToDisplayText
} from './projection.js'
