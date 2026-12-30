import type {
  EditorAnalysisState,
  EditorChange,
  EditorConfig,
  SuggestionController
} from './types.js'

export const modes = Object.freeze({
  source: 'source',
  inline: 'inline'
} as const)
export type EditorMode = (typeof modes)[keyof typeof modes]
export type DocumentKey = string | number

export interface EditorDocumentInput {
  readonly key?: DocumentKey | undefined
  readonly source: string
}

export interface EditorErrorEvent {
  readonly operation:
    | 'analysis'
    | 'replaceSource'
    | 'preview'
    | 'lineBreak'
    | 'suggestions'
    | 'copy'
    | 'paste'
    | 'files'
  readonly documentKey: DocumentKey | undefined
  readonly cause: unknown
}

export interface EditorOptions<R = never> {
  config?: EditorConfig<R>
  document?: EditorDocumentInput
  readonly?: boolean
  mode?: EditorMode
  singleLine?: boolean
  onError?(event: EditorErrorEvent): void
  onChange?(change: EditorChange<R>): void
}

export interface EditorMountOptions<R = never> {
  attributes?: Readonly<Record<string, string>>
  mountReference?(
    host: HTMLElement,
    reference: R,
    label: () => string
  ): () => void
  onKeyDown?(event: KeyboardEvent): void
  onKeyUp?(event: KeyboardEvent): void
  onBeforeInput?(event: InputEvent): void
  onFocus?(): void
  onBlur?(): void
  onLayoutChange?(): void
}

export interface EditorMount {
  setAttributes(attributes: Readonly<Record<string, string>>): void
  dispose(): void
}

export interface EditorLifecycle<R = never> {
  readonly element: HTMLElement | undefined
  readonly disposed: boolean
  readonly composing: boolean
  readonly singleLine: boolean
  readonly readonly: boolean
  readonly mode: EditorMode
  readonly analysis: EditorAnalysisState
  readonly suggestions: SuggestionController<R>
  /** Editing is available while mounted. Disposing the mount keeps the document and history. */
  mount(host: HTMLElement, options?: EditorMountOptions<R>): EditorMount
  setMode(mode: EditorMode): void
  setReadonly(value: boolean): void
  /** Apply the latest replacement as one undoable edit once mounted and composition has settled. */
  replaceSource(source: string): void
  /**
   * Start a fresh history, even when reopening the same key.
   * A failed view installation disposes the editor to protect the previous document.
   */
  openDocument(document: EditorDocumentInput): void
  focus(position?: 'end'): void
  refreshMarkdown(): void
  undo(): boolean
  redo(): boolean
  onChange(listener: (change: EditorChange<R>) => void): () => void
  onError(listener: (event: EditorErrorEvent) => void): () => void
  /** Fires after the browser has committed the composed text. */
  onCompositionEnd(listener: () => void): () => void
  dispose(): void
}
