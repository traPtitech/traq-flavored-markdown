import type { Editor as TiptapEditor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'

import type { DocumentKey } from '../lifecycle.js'
import { selection } from '../selection.js'
import type {
  EditorChange,
  EditorCommands,
  EditorEdit,
  EditorSnapshot,
  InputPart,
  ReferenceCodec
} from '../types.js'
import { createDraft } from './draft.js'
import {
  type DocumentRange,
  checkedProjectedToDocumentRange
} from './input/coordinates.js'
import { changeOrigin, dispatchEdit } from './input/history.js'
import { takeUntilAbort } from './observe.js'
import { createSnapshots } from './snapshot.js'

type EditKind = 'edit' | 'editAsync' | 'suggestion' | 'paste'

function editFailure(
  kind: EditKind,
  signal: AbortSignal,
  cause: unknown
): false {
  // Public edits propagate application errors even when the draft became stale.
  if (signal.aborted && (kind === 'suggestion' || cause === signal.reason)) {
    return false
  }

  throw cause
}

function finishAsyncEdit(
  result: Promise<unknown>,
  signal: AbortSignal,
  kind: EditKind,
  callbacks: { commit(): boolean; close(): void }
) {
  const take = takeUntilAbort(signal, callbacks)

  return result.then(
    () => take()?.commit() ?? false,
    cause => {
      take()?.close()
      return editFailure(kind, signal, cause)
    }
  )
}

type ChangeListener<R> = (change: EditorChange<R>) => void

interface ControllerOptions<R> {
  editor: () => TiptapEditor
  codec: ReferenceCodec<R>
  documentKey: DocumentKey | undefined
  readonly: () => boolean
  singleLine: () => boolean
  isComposing: () => boolean
  markdown: () => boolean
  generation: () => object
}

export function createController<R>(access: ControllerOptions<R>) {
  let snapshots = createSnapshots<R>(access.documentKey)
  const pending = new Set<AbortController>()
  const listeners = new Map<ChangeListener<R>, EditorSnapshot<R>>()
  let current: EditorSnapshot<R>

  function subscribe(listener: ChangeListener<R>) {
    if (!listeners.has(listener)) listeners.set(listener, current)

    return () => listeners.delete(listener)
  }

  function invalidate() {
    const previous = [...pending]
    pending.clear()

    for (const request of previous) request.abort()
  }

  function publish(
    next: EditorSnapshot<R>,
    origin: EditorChange['origin'],
    cancelled: readonly AbortController[] = []
  ) {
    const changed = current !== next
    const generation = access.generation()

    if (changed) {
      current = next
      invalidate()
    }

    for (const request of cancelled) request.abort()
    if (!changed) return

    // Cancellation and listeners can reenter. Each listener needs the last
    // snapshot it saw, even if a selection change supersedes a document edit.
    for (const listener of [...listeners.keys()]) {
      if (current !== next || access.generation() !== generation) return

      const previous = listeners.get(listener)
      if (!previous || previous === next) continue

      listeners.set(listener, next)
      listener(Object.freeze({ previous, current: next, origin }))
    }
  }

  const edit: EditorCommands<R>['edit'] = callback => {
    return applyEdit(draft => callback(draft.edit), 'edit')
  }

  type DraftCallback = (draft: ReturnType<typeof createDraft<R>>) => unknown

  function applyEdit(callback: DraftCallback, kind: 'edit' | 'paste'): boolean
  function applyEdit(
    callback: DraftCallback,
    kind: 'editAsync' | 'suggestion'
  ): boolean | Promise<boolean>
  function applyEdit(
    callback: DraftCallback,
    kind: EditKind
  ): boolean | Promise<boolean> {
    const editor = access.editor()
    if (editor.isDestroyed || access.readonly() || access.isComposing()) {
      return false
    }

    const start = current
    const request = new AbortController()
    const draft = createDraft(
      editor.state,
      snapshots,
      start,
      access.codec,
      access.singleLine(),
      access.markdown(),
      request.signal
    )

    pending.add(request)

    function close() {
      pending.delete(request)
      draft.close()
    }

    function commit() {
      close()

      if (
        request.signal.aborted ||
        start !== current ||
        editor.isDestroyed ||
        access.readonly() ||
        access.isComposing()
      ) {
        return false
      }

      const transaction = draft.result()
      const origin = kind === 'editAsync' ? 'edit' : kind
      return transaction ? dispatchEdit(editor, transaction, origin) : false
    }

    try {
      const result = callback(draft)

      if (
        result !== null &&
        (typeof result === 'object' || typeof result === 'function') &&
        'then' in result &&
        typeof result.then === 'function'
      ) {
        if (kind === 'edit' || kind === 'paste') {
          // The caller receives a synchronous error and cannot observe a late rejection.
          void Promise.resolve(result).catch(() => undefined)
          request.abort()
          throw new TypeError('Use editAsync for asynchronous edits')
        }

        return finishAsyncEdit(Promise.resolve(result), request.signal, kind, {
          commit,
          close
        })
      }
    } catch (error) {
      close()
      return editFailure(kind, request.signal, error)
    }

    return commit()
  }

  const commands: EditorCommands<R> = {
    edit,
    async editAsync(callback) {
      return applyEdit(draft => callback(draft.edit), 'editAsync')
    },
    insert: value => edit(change => change.insert(value)),
    replace: (range, value) => edit(change => change.replace(range, value)),
    delete: range => edit(change => change.delete(range)),
    setSelection: value => edit(change => change.setSelection(value)),
    insertLineBreak: options => edit(change => change.insertLineBreak(options)),
    coordsAt(position) {
      const { from } = checkedProjectedToDocumentRange(
        current.document.projectedText,
        selection.cursor(position)
      )
      return access.editor().view.coordsAtPos(from)
    }
  }

  return {
    commands,
    subscribe,
    dispose() {
      listeners.clear()
      invalidate()
    },
    confirm: (callback: (edit: EditorEdit<R>) => unknown) =>
      applyEdit(draft => callback(draft.edit), 'suggestion'),
    paste(parts: readonly InputPart<R>[], range: DocumentRange) {
      // Only the synchronous insertion belongs to this draft. The queue tracks the target until then.
      applyEdit(draft => draft.paste(parts, range), 'paste')
    },
    initialize() {
      current = snapshots(access.editor().state)
    },
    get snapshot() {
      return current
    },
    update(transaction: Transaction, cancelled?: readonly AbortController[]) {
      if (current) {
        publish(
          snapshots(access.editor().state, current),
          changeOrigin(transaction),
          cancelled
        )
      }
    },
    open(key: DocumentKey | undefined) {
      snapshots = createSnapshots<R>(key)
      publish(snapshots(access.editor().state), 'external')
    },
    invalidate
  }
}
