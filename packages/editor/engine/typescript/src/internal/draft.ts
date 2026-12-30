import { type EditorState, TextSelection } from '@tiptap/pm/state'
import type {
  InsertionPart,
  ProjectedRange,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

import type { EditorContentValue, EditorEdit } from '../commands.js'
import { selection } from '../selection.js'
import type { EditorSnapshot } from '../state.js'
import { replaceInput } from './input/commands.js'
import {
  type DocumentRange,
  checkedProjectedToDocumentRange,
  toDocumentPosition
} from './input/coordinates.js'
import { applyMarkdownLineBreak } from './markdown/lineBreak.js'
import type { createSnapshots } from './snapshot.js'

interface DraftOptions<R> {
  state: EditorState
  project: ReturnType<typeof createSnapshots<R>>
  initial: EditorSnapshot<R>
  codec: ReferenceCodec<R>
  singleLine: boolean
  markdown: boolean
  signal: AbortSignal
}

export function createDraft<R>({
  state,
  project,
  initial,
  codec,
  singleLine,
  markdown,
  signal
}: DraftOptions<R>) {
  // Only dispatch the finished transaction. Intermediate edits stay out of plugins and history.
  const transaction = state.tr
  let current = initial
  let open = true

  function active() {
    if (signal.aborted) return false
    if (!open) throw new Error('This edit has already finished')
    return true
  }

  function changed() {
    const previous = current
    current = project(transaction, current)
    return current !== previous
  }

  function replace(range: ProjectedRange, value: EditorContentValue<R>) {
    if (!active()) return false
    const target = checkedProjectedToDocumentRange(
      current.document.projectedText,
      range
    )

    return (
      replaceInput(transaction, target, value, codec, singleLine) && changed()
    )
  }

  const edit: EditorEdit<R> = {
    signal,
    get snapshot() {
      return current
    },
    insert: value => replace(current.selection, value),
    delete: (range = current.selection) => replace(range, ''),
    replace,
    setSelection({ anchor, head }) {
      if (!active()) return false
      checkedProjectedToDocumentRange(
        current.document.projectedText,
        selection.range(anchor, head)
      )
      transaction.setSelection(
        TextSelection.create(
          transaction.doc,
          toDocumentPosition(anchor),
          toDocumentPosition(head)
        )
      )
      return changed()
    },
    insertLineBreak(options) {
      if (!active() || singleLine) return false
      if (!markdown) return replace(current.selection, '\n')

      applyMarkdownLineBreak(state, transaction, options)
      return changed()
    }
  }

  return {
    edit: Object.freeze(edit),
    paste(parts: readonly InsertionPart<R>[], range: DocumentRange) {
      replaceInput(transaction, range, parts, codec, singleLine, 'paste')
    },
    result() {
      if (!transaction.doc.eq(state.doc)) return transaction
      if (transaction.selection.eq(state.selection)) return
      if (!transaction.docChanged) return transaction

      // Cancelling intermediate steps must preserve Redo and pending paste positions.
      const selection = transaction.selection.getBookmark().resolve(state.doc)
      return state.tr.setSelection(selection)
    },
    close() {
      open = false
    }
  }
}
