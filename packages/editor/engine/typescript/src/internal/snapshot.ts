import type { Node } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import type {
  ProjectedRange,
  StoredRange,
  TextProjection
} from '@traq-flavored-markdown/editor-core'

import type { DocumentKey } from '../lifecycle.js'
import { selection } from '../selection.js'
import type { EditorDocument, EditorSnapshot } from '../types.js'
import { documentToProjectedRange } from './input/coordinates.js'
import { documentProjection } from './input/document.js'
import { DeferredReferences } from './input/referenceAttrs.js'

class SnapshotDocument<R> implements EditorDocument<R> {
  readonly #projection: TextProjection<R>
  readonly source: string
  readonly projectedText: string
  readonly parts: TextProjection<R>['parts']
  declare readonly deferredReferences?: DeferredReferences

  constructor(
    doc: Node,
    readonly key: DocumentKey | undefined
  ) {
    const deferred: unknown = doc.firstChild?.attrs.deferredReferences
    if (deferred instanceof DeferredReferences) {
      this.deferredReferences = deferred
    }

    this.#projection = documentProjection<R>(doc)
    this.source = this.#projection.source
    this.projectedText = this.#projection.projectedText
    this.parts = this.#projection.parts
  }

  toStoredRange(range: ProjectedRange) {
    return this.#projection.toStoredRange(range)
  }

  toProjectedRange(range: StoredRange) {
    return this.#projection.toProjectedRange(range)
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
