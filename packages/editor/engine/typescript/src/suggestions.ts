import type {
  InsertionPart,
  ProjectedRange
} from '@traq-flavored-markdown/editor-core'

import type { EditorEdit } from './commands.js'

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
  readonly parts: readonly InsertionPart<R>[]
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
