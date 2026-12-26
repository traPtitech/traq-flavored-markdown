export { createEditor } from './createEditor.js'
export {
  createEditorConfig,
  createKeymap,
  createSuggestions
} from './config.js'
export { createClipboard, type EditorClipboard } from './clipboard.js'
export { selection } from './selection.js'
export {
  modes,
  type DocumentKey,
  type EditorDocumentInput,
  type EditorErrorEvent,
  type EditorMode,
  type EditorMount,
  type EditorMountOptions
} from './lifecycle.js'
export { suggestionsOf } from './internal/suggestions.js'
export type * from './types.js'
export {
  referencePlaceholder,
  partsToProjectedText,
  partsToDisplayText
} from './projection.js'
