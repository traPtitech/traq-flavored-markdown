import type { StoredRange } from './coordinates.js'
import type { SourceAnalysis } from './source.js'

type Part<R, Spelling> =
  | { readonly type: 'text'; readonly text: string }
  | ({ readonly type: 'reference'; readonly reference: R } & Spelling)

/** Newly inserted references always use the receiving document's codec. */
export type InsertionPart<R = never> = Part<
  R,
  { readonly originalSource?: never }
>
export type StoredPart<R = never> = Part<R, { readonly originalSource: string }>
export type InputPart<R = never> = InsertionPart<R> | StoredPart<R>

export interface ReferenceMatch<R> extends StoredRange {
  readonly reference: R
}

export interface ReferenceCodec<R> {
  /**
   * Ordered, disjoint, nonempty UTF-16 ranges in the original source.
   * Defer to keep the source editable as text and retry after an edit.
   */
  scan(
    source: string
  ):
    | Iterable<ReferenceMatch<R>>
    | { readonly deferred: true; readonly cause: unknown }
  /** The saved spelling of a newly inserted reference. */
  encode(reference: R): string
}

export interface ReferenceReplacement {
  /** Index of a reference in the supplied parts. */
  readonly index: number
  /** Empty text removes the reference. */
  readonly text: string
}

export interface EditorReferences<R> {
  readonly codec: ReferenceCodec<R>
  /** Visible name used for display and plain text copying. */
  label(reference: R): string
  /** Text restored when reopening a reference. Defaults to its label. */
  editText?(reference: R): string
  /** Plan replacements against the analysis of the projected text. */
  normalize?(
    parts: readonly InputPart<R>[],
    analysis?: SourceAnalysis
  ): readonly ReferenceReplacement[]
}

export const referencePlaceholder = '\uFFFC'

export const partsToDisplayText = <R>(
  parts: readonly InputPart<R>[],
  label: (reference: R) => string
) =>
  parts
    .map(part => (part.type === 'text' ? part.text : label(part.reference)))
    .join('')

/** Each reference occupies one UTF-16 code unit in the editor. */
export const partsToProjectedText = <R>(parts: readonly InputPart<R>[]) =>
  partsToDisplayText(parts, () => referencePlaceholder)
