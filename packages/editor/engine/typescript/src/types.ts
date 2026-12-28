import type {
  EditorReferences,
  MarkdownServices as EditorServices,
  InputPart,
  LineBreakOptions,
  ProjectedRange,
  StoredRange
} from '@traq-flavored-markdown/editor-core'

import type { EditorClipboard } from './clipboard.js'
import type {
  DocumentKey,
  EditorLifecycle,
  EditorOptions
} from './lifecycle.js'

export type {
  EditorRange,
  EditorReferences,
  InputPart,
  ProjectedRange,
  ReferenceCodec,
  ReferenceMatch,
  ReferenceReplacement,
  StoredRange
} from '@traq-flavored-markdown/editor-core'

export type MarkdownServices = EditorServices<HTMLElement>
export type EditorAnalysisState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'pending' }
  | {
      readonly status: 'ready'
      readonly value: ReturnType<MarkdownServices['analyze']>
    }
  | { readonly status: 'failed'; readonly error: unknown; retry(): boolean }

export type MarkdownLineBreakOptions = Pick<LineBreakOptions, 'continueItem'>

export interface EditorDocument<R = never> {
  readonly key: DocumentKey | undefined
  readonly deferredReferences?: { readonly cause: unknown }
  readonly source: string
  readonly projectedText: string
  readonly parts: readonly InputPart<R>[]
  /** Convert valid UTF-16 boundaries in the projection to saved source boundaries. */
  toStoredRange(range: ProjectedRange): StoredRange | undefined
  /** A position inside a saved reference has no unique projected boundary. */
  toProjectedRange(range: StoredRange): ProjectedRange | undefined
}

export interface EditorSelection extends ProjectedRange {
  readonly anchor: number
  readonly head: number
}

export interface EditorSnapshot<R = never> {
  readonly document: EditorDocument<R>
  readonly selection: EditorSelection
}

export interface EditorChange<R = never> {
  readonly previous: EditorSnapshot<R>
  readonly current: EditorSnapshot<R>
  readonly origin: 'input' | 'external' | 'edit' | 'history' | 'paste'
}

export type EditorContentValue<R> =
  string | InputPart<R> | readonly InputPart<R>[]

export interface EditCommands<R> {
  insert(value: EditorContentValue<R>): boolean
  replace(range: ProjectedRange, value: EditorContentValue<R>): boolean
  delete(range?: ProjectedRange): boolean
  setSelection(selection: EditorSelection): boolean
  insertLineBreak(options?: MarkdownLineBreakOptions): boolean
}

export interface EditorEdit<R = never> extends EditCommands<R> {
  readonly snapshot: EditorSnapshot<R>
  readonly signal: AbortSignal
}

export interface EditorCommands<R> extends EditCommands<R> {
  edit(
    callback: (edit: EditorEdit<R>) => Promise<unknown>
  ): false | Promise<boolean>
  edit(callback: (edit: EditorEdit<R>) => unknown): boolean
  coordsAt(
    position: number
  ): Readonly<{ top: number; left: number; bottom: number; right: number }>
}

export interface Editor<R = never>
  extends EditorLifecycle<R>, EditorCommands<R> {
  readonly snapshot: EditorSnapshot<R>
}

export type CreateEditorOptions<R = never> = EditorOptions<R>

export interface SuggestionMenuState<R> {
  readonly items: readonly SuggestionItem<R>[]
  readonly activeIndex: number
  /** Confirm only if this query is still current. */
  confirm(index: number): boolean
}

export interface SuggestionController<R> {
  readonly menu: SuggestionMenuState<R> | undefined
  subscribe(
    listener: (menu: SuggestionMenuState<R> | undefined) => void
  ): () => void
  next(): boolean
  previous(): boolean
  activate(index: number): boolean
  /** Returns whether the confirmation was accepted, including deferred work. */
  confirm(index?: number): boolean
  close(): boolean
  update(): void
}

export interface SuggestionQuery {
  readonly text: string
  readonly selection: ProjectedRange
  readonly signal: AbortSignal
}

export interface SuggestionItem<R> {
  readonly label: string
  readonly parts: readonly InputPart<R>[]
}

export interface SuggestionResult<R> {
  /** Half-open UTF-16 offsets into the query text. */
  readonly range: ProjectedRange
  readonly items: readonly SuggestionItem<R>[]
}

export interface SuggestionConfirmation<R> {
  readonly edit: EditorEdit<R>
  readonly range: ProjectedRange
  readonly item: SuggestionItem<R>
  readonly index: number
}

export interface EditorSuggestions<R> {
  readonly duringComposition?:
    boolean | ((query: Omit<SuggestionQuery, 'signal'>) => boolean)
  query(
    input: SuggestionQuery
  ): SuggestionResult<R> | undefined | Promise<SuggestionResult<R> | undefined>
  /** Replace the default edit.replace(range, item.parts) in one undoable draft. */
  onConfirm?(confirmation: SuggestionConfirmation<R>): unknown
  /** Replaces the menu bindings. Unhandled keys reach the editor keymap. */
  readonly keymap?: EditorKeymap<R>
}

export interface EditorConfig<R = never> {
  readonly markdown?: MarkdownServices
  readonly references?: EditorReferences<R>
  readonly suggestions?: EditorSuggestions<R>
  readonly clipboard?: EditorClipboard<R>
  readonly keymap?: EditorKeymap<R>
}

export type EditorKeymap<R = never> = (
  event: KeyboardEvent,
  editor: Editor<R>
) => boolean
