import type { Node } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'

import type { DocumentKey } from '../lifecycle.js'
import { partsToProjectedText } from '../projection.js'
import { selection } from '../selection.js'
import type {
  EditorDocument,
  EditorSnapshot,
  ReferenceCodec
} from '../types.js'
import { projectedRange } from './input/coordinates.js'
import { contentToParts, serializeInput } from './input/document.js'
import { DeferredReferences } from './input/referenceAttrs.js'

export function createSnapshots<R>(
  codec: ReferenceCodec<R>,
  key?: DocumentKey
) {
  const documents = new WeakMap<Node, EditorDocument<R>>()

  function documentFor(doc: Node) {
    const prior = documents.get(doc)
    if (prior) return prior

    const parts = Object.freeze(
      contentToParts<R>(doc).map(part => Object.freeze(part))
    )
    const deferred: unknown = doc.firstChild?.attrs.deferredReferences
    const value = Object.freeze({
      key,
      ...(deferred instanceof DeferredReferences && {
        deferredReferences: deferred
      }),
      source: serializeInput(parts, codec),
      text: partsToProjectedText(parts),
      parts
    })

    documents.set(doc, value)
    return value
  }

  return function snapshot(
    state: Pick<EditorState, 'doc' | 'selection'>,
    previous?: EditorSnapshot<R>
  ): EditorSnapshot<R> {
    const document = documentFor(state.doc)
    const { from, to } = projectedRange(state.doc, state.selection)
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
