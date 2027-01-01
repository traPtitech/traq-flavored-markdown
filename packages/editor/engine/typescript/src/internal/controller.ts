import type { Editor as TiptapEditor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import type {
  InsertionPart,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

import type { EditorCommands, EditorEdit } from '../commands.js'
import { selection } from '../selection.js'
import type { DocumentLifetime } from './documentLifetime.js'
import { createDraft } from './draft.js'
import {
  type DocumentRange,
  checkedProjectedToDocumentRange
} from './input/coordinates.js'
import { changeOrigin, dispatchEdit } from './input/history.js'
import { takeUntilAbort } from './observe.js'
import { createSnapshotStore } from './snapshotStore.js'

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

interface ControllerOptions<R> {
  editor: TiptapEditor
  codec: ReferenceCodec<R>
  lifetime: DocumentLifetime
  readonly: () => boolean
  singleLine: () => boolean
  isComposing: () => boolean
  markdown: () => boolean
}

export function createController<R>(access: ControllerOptions<R>) {
  const { editor, lifetime } = access
  const snapshots = createSnapshotStore<R>(editor.state, lifetime, invalidate)
  const pending = new Set<AbortController>()

  function invalidate() {
    const previous = [...pending]
    pending.clear()

    for (const request of previous) request.abort()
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
    if (editor.isDestroyed || access.readonly() || access.isComposing()) {
      return false
    }

    const start = snapshots.current
    const request = lifetime.createRequest()
    const draft = createDraft({
      state: editor.state,
      project: snapshots.project,
      initial: start,
      codec: access.codec,
      singleLine: access.singleLine(),
      markdown: access.markdown(),
      signal: request.signal
    })

    pending.add(request)

    function close() {
      pending.delete(request)
      draft.close()
    }

    function commit() {
      close()

      if (
        request.signal.aborted ||
        start !== snapshots.current ||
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
        snapshots.current.document.projectedText,
        selection.cursor(position)
      )
      return editor.view.coordsAtPos(from)
    }
  }

  return {
    commands,
    subscribe: snapshots.subscribe,
    dispose() {
      snapshots.clear()
      invalidate()
    },
    confirm: (callback: (edit: EditorEdit<R>) => unknown) =>
      applyEdit(draft => callback(draft.edit), 'suggestion'),
    paste(parts: readonly InsertionPart<R>[], range: DocumentRange) {
      // Only the synchronous insertion belongs to this draft. The queue tracks the target until then.
      applyEdit(draft => draft.paste(parts, range), 'paste')
    },
    get snapshot() {
      return snapshots.current
    },
    update(transaction: Transaction, cancelled?: readonly AbortController[]) {
      snapshots.update(editor.state, changeOrigin(transaction), cancelled)
    },
    open: () => snapshots.open(editor.state),
    invalidate
  }
}
