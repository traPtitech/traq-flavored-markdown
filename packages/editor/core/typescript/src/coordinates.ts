/** A half-open UTF-16 range in the exact string supplied for analysis or editing. */
export interface EditorRange {
  readonly from: number
  readonly to: number
}

// Keep plain range literals ergonomic while making the two coordinate spaces incompatible.
declare const coordinateSpace: unique symbol

/** Offsets into document.source, including the full saved spelling of references. */
export interface StoredRange extends EditorRange {
  readonly [coordinateSpace]?: 'stored'
}

/** Offsets into document.projectedText, where each reference occupies one unit. */
export interface ProjectedRange extends EditorRange {
  readonly [coordinateSpace]?: 'projected'
}

function isBoundary(source: string, offset: number) {
  return (
    Number.isInteger(offset) &&
    offset >= 0 &&
    offset <= source.length &&
    !(
      offset > 0 &&
      offset < source.length &&
      /[\uD800-\uDBFF]/.test(source[offset - 1] ?? '') &&
      /[\uDC00-\uDFFF]/.test(source[offset] ?? '')
    )
  )
}

export function isEditorRange(source: string, { from, to }: EditorRange) {
  return from <= to && isBoundary(source, from) && isBoundary(source, to)
}

export function assertEditorRange(source: string, range: EditorRange) {
  if (!isEditorRange(source, range)) {
    throw new RangeError('Invalid source selection')
  }
}
