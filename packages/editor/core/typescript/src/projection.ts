import {
  type ProjectedRange,
  type StoredRange,
  isEditorRange
} from './coordinates.js'
import { type InputPart, referencePlaceholder } from './references.js'

/** Each stored reference retains the exact spelling captured on insertion. */
export type StoredPart<R = never> = Required<InputPart<R>>

export interface TextProjection<R = never> {
  readonly source: string
  readonly projectedText: string
  readonly parts: readonly StoredPart<R>[]
  /** Convert valid UTF-16 boundaries in the projection to saved source boundaries. */
  toStoredRange(range: ProjectedRange): StoredRange | undefined
  /** A position inside a saved reference has no unique projected boundary. */
  toProjectedRange(range: StoredRange): ProjectedRange | undefined
}

interface ReferenceOffset {
  readonly stored: number
  readonly storedEnd: number
  readonly projected: number
}

/** Map stored UTF-16 offsets to a view in which every reference occupies one unit. */
export function createTextProjection<R>(
  input: readonly StoredPart<R>[]
): TextProjection<R> {
  const references: ReferenceOffset[] = []
  const parts: StoredPart<R>[] = []
  let source = ''
  let projectedText = ''

  for (const part of input) {
    if (part.type === 'reference') {
      const spelling = part.originalSource
      if (typeof spelling !== 'string' || !spelling) {
        throw new TypeError('Expected a nonempty stored reference')
      }

      references.push({
        stored: source.length,
        storedEnd: source.length + spelling.length,
        projected: projectedText.length
      })

      source += spelling
      projectedText += referencePlaceholder
    } else {
      source += part.text
      projectedText += part.text
    }

    parts.push(Object.freeze({ ...part }))
  }

  // Between references the strings differ by a constant offset. At a shared
  // boundary use the preceding reference, so adjacent atoms round-trip too.
  function preceding(space: 'stored' | 'projected', position: number) {
    let low = 0
    let high = references.length

    while (low < high) {
      const middle = (low + high) >>> 1
      if (references[middle]![space] < position) low = middle + 1
      else high = middle
    }

    return references[low - 1]
  }

  function stored(position: number) {
    const reference = preceding('projected', position)
    return reference
      ? reference.storedEnd + position - (reference.projected + 1)
      : position
  }

  function projected(position: number) {
    const reference = preceding('stored', position)
    if (!reference) return position
    if (position < reference.storedEnd) return undefined
    return reference.projected + 1 + position - reference.storedEnd
  }

  function toStoredRange(range: ProjectedRange): StoredRange | undefined {
    if (!isEditorRange(projectedText, range)) return undefined

    return Object.freeze({
      from: stored(range.from),
      to: stored(range.to)
    })
  }

  function toProjectedRange(range: StoredRange): ProjectedRange | undefined {
    if (!isEditorRange(source, range)) return undefined

    const from = projected(range.from)
    const to = projected(range.to)
    if (from === undefined || to === undefined) return undefined

    return Object.freeze({ from, to })
  }

  return Object.freeze({
    source,
    projectedText,
    parts: Object.freeze(parts),
    toStoredRange,
    toProjectedRange
  })
}
