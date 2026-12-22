import type {
  EditorRange,
  MarkdownServices as EditorServices,
  LineBreakOptions,
  SourceAnalysis
} from '@traq-flavored-markdown/sdk/editor'

export type { EditorRange }
export type MarkdownServices = EditorServices<HTMLElement>
export type SourceRange = EditorRange
export type MarkdownLineBreakOptions = Pick<LineBreakOptions, 'continueItem'>

export type InputPart<R = never> =
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'reference'
      readonly reference: R
      readonly originalSource?: string
    }

export interface ReferenceReplacement {
  /** Index of a reference in the supplied parts. */
  readonly index: number
  /** Empty text removes the reference. */
  readonly text: string
}

export interface ReferenceCodec<R> {
  parse(source: string): readonly InputPart<R>[]
  serialize(parts: readonly InputPart<R>[]): string

  /** Plan literal replacements for references in the supplied snapshot. */
  normalize?(
    parts: readonly InputPart<R>[],
    analysis?: SourceAnalysis
  ): readonly ReferenceReplacement[]
}

export interface EditorReferences<R> extends ReferenceCodec<R> {
  label(reference: R): string
  /** Authored text restored when reopening a reference. Defaults to label. */
  editText?(reference: R): string
}

export type PastePlan =
  { type: 'handled' } | { type: 'text'; text: string | Promise<string> }

export type PreparePaste = (
  event: ClipboardEvent,
  signal: AbortSignal
) => PastePlan | undefined

export interface EditorClipboard<R> {
  read?(
    data: Pick<DataTransfer, 'getData'>
  ): readonly InputPart<R>[] | undefined
  write?(
    data: Pick<DataTransfer, 'setData'>,
    parts: readonly InputPart<R>[]
  ): void
  fromText?(
    text: string,
    before: string,
    after: string
  ): readonly InputPart<R>[] | undefined
  preparePaste?: PreparePaste
}

export interface EditorSnapshot {
  /** Serialized value as supplied to v-model. */
  readonly value: string
  /** Projected text. Each reference occupies one UTF-16 code unit. */
  readonly text: string
  readonly selection: EditorRange
}

export interface SuggestionQuery {
  readonly text: string
  readonly selection: EditorRange
  readonly signal: AbortSignal
}

export interface SuggestionItem<R> {
  readonly label: string
  readonly parts: readonly InputPart<R>[]
}

export interface SuggestionResult<R> {
  /** Half-open UTF-16 offsets into the query text. */
  readonly range: EditorRange
  readonly items: readonly SuggestionItem<R>[]
}

export interface EditorSuggestions<R> {
  query(
    input: SuggestionQuery
  ): SuggestionResult<R> | undefined | Promise<SuggestionResult<R> | undefined>
}

export interface EditorConfig<R = never> {
  readonly markdown?: MarkdownServices
  readonly references?: EditorReferences<R>
  readonly suggestions?: EditorSuggestions<R>
  readonly clipboard?: EditorClipboard<R>
}

export interface InsertOptions {
  readonly focus?: boolean
  /** Defaults to the current selection in projected text. */
  readonly range?: EditorRange
}

export interface MarkdownEditorHandle<R = never> {
  readonly element?: HTMLElement | undefined
  focus(position?: 'end'): void
  refreshMarkdown(): void
  getSnapshot(): EditorSnapshot
  getSelection(): EditorRange
  setSelection(range: EditorRange): void
  insertParts(parts: readonly InputPart<R>[], options?: InsertOptions): void
  insertText(text: string, options?: InsertOptions): void
  insertLineBreak(options?: MarkdownLineBreakOptions): void
}
