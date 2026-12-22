import type { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import type { PastePlan } from '../../types.js'
import { type DocumentRange, documentRange } from './coordinates.js'
import { editInput } from './editOperation.js'

type Insert = (range: DocumentRange) => void
type Plan = PastePlan | { type: 'parts'; insert: Insert }

interface PendingPaste {
  view: EditorView
  range: DocumentRange
  controller: AbortController
  order: number
  depth: number
  insert?: Insert
}

const sameRange = (left: DocumentRange, right: DocumentRange) =>
  left.from === right.from && left.to === right.to

/** The paste belongs to its original target, even when the caret has moved on. */
export function createPasteQueue(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  isComposing: () => boolean
  onError: (error: unknown) => void
}) {
  const pending = new Set<PendingPaste>()
  let inserting: PendingPaste | undefined
  let nextOrder = 0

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

        // Stay before intervening typing, but follow an earlier paste at this caret.
        if (from === to) {
          const follow = inserting && sameRange(request.range, inserting.range)
          const position = step.map(from, follow ? 1 : -1)
          request.range = documentRange({ from: position, to: position })
        } else {
          request.range = documentRange({
            from: step.map(from, 1),
            to: step.map(to, -1)
          })
        }
      }
    }
  }

  function settle() {
    if (inserting || options.isComposing()) return

    // Earlier targets move as unrelated, ready pastes are applied.
    const blocked: PendingPaste[] = []

    for (const request of pending) {
      const { view, range, insert } = request
      if (blocked.some(earlier => sameRange(earlier.range, range))) continue

      if (!insert) {
        if (range.from === range.to) blocked.push(request)
        continue
      }

      pending.delete(request)
      const current = options.editor()
      if (
        !current ||
        current.isDestroyed ||
        current.view !== view ||
        options.readonly()
      ) {
        continue
      }

      const before = undoDepth(view.state)
      inserting = request

      try {
        editInput(current, () => insert(range))
      } finally {
        inserting = undefined
      }

      // An earlier request may finish after a later one reserved its undo position.
      const delta = undoDepth(view.state) - before
      for (const later of pending) {
        if (later.order > request.order) later.depth += delta
      }
    }
  }

  function prepare(
    view: EditorView,
    range: DocumentRange,
    handler: (signal: AbortSignal) => Plan
  ) {
    const controller = new AbortController()
    const request: PendingPaste = {
      view,
      range,
      controller,
      order: nextOrder++,
      depth: undoDepth(view.state)
    }

    try {
      const plan = handler(controller.signal)
      if (plan.type === 'handled') return

      if (range.from !== range.to) {
        for (const previous of pending) {
          if (sameRange(previous.range, range)) cancel(previous)
        }
      }

      pending.add(request)

      const ready = (text: string) => {
        if (!pending.has(request)) return

        if (!text) {
          pending.delete(request)
        } else {
          const inserted = options.singleLine()
            ? text.replace(/[\r\n]+/g, ' ')
            : text
          request.insert = target => {
            view.dispatch(
              view.state.tr.insertText(inserted, target.from, target.to)
            )
          }
        }

        settle()
      }

      if (plan.type === 'parts') {
        request.insert = plan.insert
        settle()
      } else if (typeof plan.text === 'string') {
        ready(plan.text)
      } else {
        view.dispatch(closeHistory(view.state.tr))
        void plan.text.then(ready).catch(error => {
          pending.delete(request)
          if (!controller.signal.aborted) options.onError(error)
          settle()
        })
      }
    } catch (error) {
      cancel(request)
      throw error
    }
  }

  return {
    prepare,
    map,
    settle,
    undoPending() {
      const latest = [...pending].at(-1)
      if (!latest || undoDepth(latest.view.state) > latest.depth) return false

      cancel(latest)
      return true
    },
    cancelAll() {
      for (const request of pending) cancel(request)
    }
  }
}
