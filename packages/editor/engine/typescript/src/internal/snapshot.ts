import type { Node } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { isEditorRange } from '@traq-flavored-markdown/editor-core'

import type { DocumentKey } from '../lifecycle.js'
import { referencePlaceholder } from '../projection.js'
import { selection } from '../selection.js'
import type {
  EditorDocument,
  EditorSnapshot,
  InputPart,
  ProjectedRange,
  StoredRange
} from '../types.js'
import { documentToProjectedRange } from './input/coordinates.js'
import { contentToParts, storedPartText } from './input/document.js'
import { DeferredReferences } from './input/referenceAttrs.js'

interface ReferenceOffset {
  readonly stored: number
  readonly storedEnd: number
  readonly projected: number
}

class SnapshotDocument<R> implements EditorDocument<R> {
  readonly #references: ReferenceOffset[] = []
  readonly source: string
  readonly projectedText: string
  readonly parts: readonly InputPart<R>[]
  declare readonly deferredReferences?: DeferredReferences

  constructor(
    doc: Node,
    readonly key: DocumentKey | undefined
  ) {
    const deferred: unknown = doc.firstChild?.attrs.deferredReferences
    if (deferred instanceof DeferredReferences) {
      this.deferredReferences = deferred
    }

    const parts = contentToParts<R>(doc)
    let source = ''
    let projectedText = ''

    for (const part of parts) {
      Object.freeze(part)
      const spelling = storedPartText(part)

      if (part.type === 'reference') {
        this.#references.push({
          stored: source.length,
          storedEnd: source.length + spelling.length,
          projected: projectedText.length
        })
        projectedText += referencePlaceholder
      } else {
        projectedText += part.text
      }

      source += spelling
    }

    this.source = source
    this.projectedText = projectedText
    this.parts = Object.freeze(parts)
  }

  // Between references the strings differ by a constant offset. At a shared
  // boundary use the preceding reference, so adjacent atoms round-trip too.
  #preceding(space: 'stored' | 'projected', position: number) {
    let low = 0
    let high = this.#references.length

    while (low < high) {
      const middle = (low + high) >>> 1
      if (this.#references[middle]![space] < position) low = middle + 1
      else high = middle
    }

    return this.#references[low - 1]
  }

  #stored(position: number) {
    const reference = this.#preceding('projected', position)
    return reference
      ? reference.storedEnd + position - (reference.projected + 1)
      : position
  }

  #projected(position: number) {
    const reference = this.#preceding('stored', position)
    if (!reference) return position
    if (position < reference.storedEnd) return undefined
    return reference.projected + 1 + position - reference.storedEnd
  }

  toStoredRange(range: ProjectedRange): StoredRange | undefined {
    if (!isEditorRange(this.projectedText, range)) return undefined

    return Object.freeze({
      from: this.#stored(range.from),
      to: this.#stored(range.to)
    })
  }

  toProjectedRange(range: StoredRange): ProjectedRange | undefined {
    if (!isEditorRange(this.source, range)) return undefined

    const from = this.#projected(range.from)
    const to = this.#projected(range.to)
    if (from === undefined || to === undefined) return undefined

    return Object.freeze({ from, to })
  }
}

export function createSnapshots<R>(key?: DocumentKey) {
  const documents = new WeakMap<Node, EditorDocument<R>>()

  function documentFor(doc: Node) {
    const prior = documents.get(doc)
    if (prior) return prior

    const value = Object.freeze(new SnapshotDocument<R>(doc, key))

    documents.set(doc, value)
    return value
  }

  return function snapshot(
    state: Pick<EditorState, 'doc' | 'selection'>,
    previous?: EditorSnapshot<R>
  ): EditorSnapshot<R> {
    const document = documentFor(state.doc)
    const { from, to } = documentToProjectedRange(state.doc, state.selection)
    const { anchor, head } =
      state.selection.anchor > state.selection.head
        ? { anchor: to, head: from }
        : { anchor: from, head: to }

    if (
      previous?.document === document &&
      previous.selection.anchor === anchor &&
      previous.selection.head === head
    ) {
      return previous
    }

    return Object.freeze({ document, selection: selection.range(anchor, head) })
  }
}
