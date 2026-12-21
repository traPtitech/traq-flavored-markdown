import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import type { PreparePaste } from '../../types.js'
import { type DocumentRange, documentRange } from './coordinates.js'
import { editInput } from './editOperation.js'

interface PendingPaste {
  view: EditorView
  range: DocumentRange
  controller: AbortController
  text?: string
}

/** The paste belongs to its original target, even when the caret has moved on. */
export function createPasteQueue(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  isComposing: () => boolean
  onError: (error: unknown) => void
}) {
  const pending = new Set<PendingPaste>()

  function cancel(request: PendingPaste) {
    pending.delete(request)
    request.controller.abort()
  }

  function map(transaction: Transaction) {
    if (!transaction.docChanged) return

    for (const request of pending) {
      for (const step of transaction.mapping.maps) {
        const { from, to } = request.range
        let touched = false
        step.forEach((start, end) => {
          if (start < to && end > from) touched = true
        })

        if (touched) {
          cancel(request)
          break
        }

        // A collapsed target stays before text typed while waiting.
        const start = step.map(from, from === to ? -1 : 1)
        request.range = documentRange({ from: start, to: step.map(to, -1) })
      }
    }
  }

  function apply(request: PendingPaste) {
    if (!pending.has(request) || options.isComposing()) return

    const { view, range, text } = request
    if (text === undefined) return

    pending.delete(request)
    const current = options.editor()
    if (
      !text ||
      !current ||
      current.isDestroyed ||
      current.view !== view ||
      options.readonly()
    ) {
      return
    }

    const inserted = options.singleLine() ? text.replace(/[\r\n]+/g, ' ') : text

    editInput(current, () => {
      view.dispatch(view.state.tr.insertText(inserted, range.from, range.to))
    })
  }

  function prepare(
    view: EditorView,
    range: DocumentRange,
    event: ClipboardEvent,
    handler: PreparePaste
  ) {
    const controller = new AbortController()
    const request: PendingPaste = { view, range, controller }
    pending.add(request)

    try {
      const plan = handler(event, controller.signal)

      if (!plan || plan.type === 'handled') {
        pending.delete(request)
        return !!plan
      }

      const insert = (text: string) => {
        request.text = text
        apply(request)
      }

      if (typeof plan.text === 'string') {
        insert(plan.text)
      } else {
        void plan.text.then(insert).catch(error => {
          pending.delete(request)
          if (!controller.signal.aborted) options.onError(error)
        })
      }

      return true
    } catch (error) {
      cancel(request)
      throw error
    }
  }

  return {
    prepare,
    map,
    cancelAll() {
      for (const request of pending) cancel(request)
    },
    settle() {
      for (const request of pending) apply(request)
    }
  }
}
