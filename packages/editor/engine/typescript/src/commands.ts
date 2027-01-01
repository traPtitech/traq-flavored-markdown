import type {
  InsertionPart,
  LineBreakOptions,
  ProjectedRange
} from '@traq-flavored-markdown/editor-core'

import type { EditorSelection, EditorSnapshot } from './state.js'

export type MarkdownLineBreakOptions = Pick<LineBreakOptions, 'continueItem'>

export type EditorContentValue<R> =
  string | InsertionPart<R> | readonly InsertionPart<R>[]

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
  edit(callback: (edit: EditorEdit<R>) => void | boolean): boolean
  editAsync(
    callback: (edit: EditorEdit<R>) => void | boolean | PromiseLike<unknown>
  ): Promise<boolean>
  coordsAt(
    position: number
  ): Readonly<{ top: number; left: number; bottom: number; right: number }>
}
