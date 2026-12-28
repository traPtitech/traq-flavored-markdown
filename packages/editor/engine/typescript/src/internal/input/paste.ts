import type { Editor } from '@tiptap/core'
import {
  closeHistory,
  isHistoryTransaction,
  undoDepth
} from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import type { PasteContent } from '../../clipboard.js'
import type { InputPart } from '../../types.js'
import type { CaptureError } from '../editorEvents.js'
import { hasInsertion } from './commands.js'
import { type DocumentRange, checkedDocumentRange } from './coordinates.js'
import { editInput } from './editOperation.js'

interface PendingPaste<R> {
  range: DocumentRange
  readonly controller: AbortController
  readonly report: (cause: unknown) => void
  readonly order: number
  laterEdits: number
  parts?: readonly InputPart<R>[]
}

const sameRange = (left: DocumentRange, right: DocumentRange) =>
  left.from === right.from && left.to === right.to

// A host conversion can outlive the editor even if the host ignores cancellation.
function observe<T>(
  result: Promise<T>,
  signal: AbortSignal,
  callbacks: { ready(value: T): void; fail(error: unknown): void } | undefined
) {
  const release = () => {
    callbacks = undefined
  }

  if (signal.aborted) release()
  else {
    signal.addEventListener('abort', release, { once: true })
  }

  void result
    .then(value => callbacks?.ready(value))
    .catch(error => callbacks?.fail(error))
    .finally(release)
}

/** The paste belongs to its original target, even when the caret has moved on. */
export function createPasteQueue<R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  isComposing: () => boolean
  captureError: CaptureError
  pasteParts: (parts: readonly InputPart<R>[], range: DocumentRange) => void
}) {
  const pending = new Set<PendingPaste<R>>()
  let inserting: PendingPaste<R> | undefined
  let nextOrder = 0
  let previousDepth = 0

  function cancel(request: PendingPaste<R>) {
    pending.delete(request)
    request.controller.abort()
  }

  function trackHistory(transaction: Transaction, depth: number) {
    const delta = depth - previousDepth
    if (!delta) return

    previousDepth = depth

    // On overflow ProseMirror discards several old events while adding one.
    const added = delta < 0 && !isHistoryTransaction(transaction) ? 1 : delta

    for (const request of pending) {
      if (inserting && inserting.order < request.order && !request.laterEdits) {
        continue
      }

      request.laterEdits = Math.min(
        depth,
        Math.max(0, request.laterEdits + added)
      )
    }
  }

  function map(transaction: Transaction) {
    if (!pending.size) return
    const editor = options.editor()
    if (editor) trackHistory(transaction, undoDepth(editor.state))
    if (!transaction.docChanged) return

    for (const request of pending) {
      const follow = inserting && sameRange(request.range, inserting.range)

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
          const position = step.map(from, follow ? 1 : -1)
          request.range = checkedDocumentRange({ from: position, to: position })
        } else {
          request.range = checkedDocumentRange({
            from: step.map(from, 1),
            to: step.map(to, -1)
          })
        }
      }
    }
  }

  function settle() {
    if (inserting || options.isComposing()) return

    // Blocked targets move as unrelated, ready pastes are applied.
    const blocked: PendingPaste<R>[] = []

    for (const request of pending) {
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
        editInput(current, () => options.pasteParts(parts, range))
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
    const controller = new AbortController()
    const request: PendingPaste<R> = {
      range,
      controller,
      report: options.captureError('paste'),
      order: nextOrder++,
      laterEdits: 0
    }

    if (!pending.size) previousDepth = undoDepth(view.state)

    if (range.from !== range.to) {
      for (const previous of pending) {
        if (sameRange(previous.range, range)) cancel(previous)
      }
    }

    pending.add(request)

    const fail = (error: unknown) => {
      if (!pending.delete(request)) return
      request.report(error)
      settle()
    }

    const ready = (content: PasteContent<R>) => {
      if (!pending.has(request)) return
      const value = content ?? text
      const parts: readonly InputPart<R>[] =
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
      if (pending.has(request)) view.dispatch(closeHistory(view.state.tr))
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
      for (const request of pending) cancel(request)
    }
  }
}
