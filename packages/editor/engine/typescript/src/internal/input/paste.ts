import type { Editor } from '@tiptap/core'
import { isHistoryTransaction, undoDepth } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { InsertionPart } from '@traq-flavored-markdown/editor-core'

import type { PasteContent } from '../../clipboard.js'
import type { CaptureError } from '../documentLifetime.js'
import { observe } from '../observe.js'
import { hasInsertion } from './commands.js'
import { type DocumentRange, checkedDocumentRange } from './coordinates.js'
import { changeOrigin, finishTyping } from './history.js'

interface PendingPaste<R> {
  range: DocumentRange
  readonly controller: AbortController
  readonly report: (cause: unknown) => void
  readonly order: number
  laterEdits: number
  parts?: readonly InsertionPart<R>[]
}

const sameRange = (left: DocumentRange, right: DocumentRange) =>
  left.from === right.from && left.to === right.to

function mapPasteRange(
  range: DocumentRange,
  transaction: Transaction,
  follow: boolean
) {
  for (const step of transaction.mapping.maps) {
    const { from, to } = range
    let touched = false

    step.forEach((start, end) => {
      if (start < to && end > from) touched = true
    })

    if (touched) return

    // Stay before intervening typing, but follow an earlier paste at this caret.
    if (from === to) {
      const position = step.map(from, follow ? 1 : -1)
      range = checkedDocumentRange({ from: position, to: position })
    } else {
      range = checkedDocumentRange({
        from: step.map(from, 1),
        to: step.map(to, -1)
      })
    }
  }

  return range
}

/** The paste belongs to its original target, even when the caret has moved on. */
export function createPasteQueue<R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  isComposing: () => boolean
  createRequest: () => AbortController
  captureError: CaptureError
  pasteParts: (parts: readonly InsertionPart<R>[], range: DocumentRange) => void
}) {
  const pending = new Set<PendingPaste<R>>()
  let inserting: PendingPaste<R> | undefined
  let nextOrder = 0
  let previousDepth = 0

  function cancel(request: PendingPaste<R>) {
    pending.delete(request)
    request.controller.abort()
  }

  function trackHistory(
    transaction: Transaction,
    depth: number,
    paste: PendingPaste<R> | undefined
  ) {
    const delta = depth - previousDepth
    if (!delta) return

    previousDepth = depth

    // On overflow ProseMirror discards several old events while adding one.
    const added = delta < 0 && !isHistoryTransaction(transaction) ? 1 : delta

    for (const request of pending) {
      if (paste && paste.order < request.order && !request.laterEdits) {
        continue
      }

      request.laterEdits = Math.min(
        depth,
        Math.max(0, request.laterEdits + added)
      )
    }
  }

  function map(transaction: Transaction, appended: readonly Transaction[]) {
    const cancelled: AbortController[] = []
    if (!pending.size) return cancelled

    // A paste listener may dispatch a separate edit before pasteParts returns.
    const paste = changeOrigin(transaction) === 'paste' ? inserting : undefined
    const editor = options.editor()
    if (editor) trackHistory(transaction, undoDepth(editor.state), paste)

    // Abort listeners can start new pastes. Finish mapping the entire batch first.
    for (const change of [transaction, ...appended]) {
      if (!change.docChanged) continue

      for (const request of pending) {
        const follow = !!paste && sameRange(request.range, paste.range)
        const range = mapPasteRange(request.range, change, follow)

        if (range) {
          request.range = range
        } else {
          pending.delete(request)
          cancelled.push(request.controller)
        }
      }
    }

    return cancelled
  }

  function settle() {
    if (inserting) return

    // Blocked targets move as unrelated, ready pastes are applied.
    const blocked: PendingPaste<R>[] = []

    for (const request of pending) {
      if (options.isComposing()) return

      const { range, parts } = request
      if (blocked.some(earlier => sameRange(earlier.range, range))) continue

      if (!parts) {
        if (range.from === range.to) blocked.push(request)
        continue
      }

      const current = options.editor()
      if (!current || current.isDestroyed || options.readonly()) {
        cancel(request)
        continue
      }

      pending.delete(request)
      inserting = request

      try {
        options.pasteParts(parts, range)
      } catch (error) {
        request.report(error)
      } finally {
        inserting = undefined
      }
    }
  }

  function prepare(
    view: EditorView,
    range: DocumentRange,
    text: string,
    handler: (signal: AbortSignal) => PasteContent<R> | Promise<PasteContent<R>>
  ) {
    const controller = options.createRequest()
    const request: PendingPaste<R> = {
      range,
      controller,
      report: options.captureError('paste'),
      order: nextOrder++,
      laterEdits: 0
    }

    if (!pending.size) previousDepth = undoDepth(view.state)

    // An abort listener may replace the document or reserve this range again.
    // Publish the reservation first so both operations can cancel it.
    pending.add(request)

    if (range.from !== range.to) {
      for (const previous of [...pending]) {
        if (previous === request || !sameRange(previous.range, range)) continue

        cancel(previous)
        if (!pending.has(request)) return
      }
    }

    const fail = (error: unknown) => {
      if (!pending.delete(request)) return
      request.report(error)
      settle()
    }

    const ready = (content: PasteContent<R>) => {
      if (!pending.has(request)) return
      const value = content ?? text
      const parts: readonly InsertionPart<R>[] =
        typeof value === 'string' ? [{ type: 'text', text: value }] : value

      if (hasInsertion(parts)) {
        request.parts = parts
      } else {
        pending.delete(request)
      }

      settle()
    }

    try {
      const result = handler(controller.signal)

      if (result && typeof result === 'object' && 'then' in result) {
        observe(Promise.resolve(result), controller.signal, { ready, fail })
      } else {
        ready(result)
      }

      // A synchronous conversion can also be waiting for IME or another paste.
      if (pending.has(request)) finishTyping(view)
    } catch (error) {
      fail(error)
    }
  }

  return {
    prepare,
    map,
    settle,
    undoPending() {
      const latest = [...pending].at(-1)
      if (!latest || latest.laterEdits) return false

      cancel(latest)
      return true
    },
    cancelAll() {
      const previous = [...pending]
      pending.clear()

      for (const request of previous) request.controller.abort()
    }
  }
}
