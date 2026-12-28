import type { Editor as TiptapEditor } from '@tiptap/core'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'

import type { DocumentKey } from '../lifecycle.js'
import { selection } from '../selection.js'
import type {
  EditorChange,
  EditorCommands,
  EditorEdit,
  EditorSnapshot,
  ReferenceCodec
} from '../types.js'
import { createDraft } from './draft.js'
import { checkedProjectedToDocumentRange } from './input/coordinates.js'
import { createSnapshots } from './snapshot.js'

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

function origin(transaction: Transaction): EditorChange['origin'] {
  if (transaction.getMeta('preventUpdate')) return 'external'
  if (transaction.getMeta('tfmEdit')) return 'edit'
  if (isHistoryTransaction(transaction)) return 'history'
  if (transaction.getMeta('uiEvent') === 'paste') return 'paste'
  return 'input'
}

export const isSuggestionEdit = (transaction: Transaction) =>
  transaction.getMeta('tfmEdit') === 'suggestion'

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

  function publish(next: EditorSnapshot<R>, origin: EditorChange['origin']) {
    if (current === next) return

    const generation = access.generation()
    current = next
    invalidate()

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

  function edit(
    callback: (edit: EditorEdit<R>) => Promise<unknown>
  ): false | Promise<boolean>
  function edit(callback: (edit: EditorEdit<R>) => unknown): boolean
  function edit(
    callback: (edit: EditorEdit<R>) => unknown
  ): boolean | Promise<boolean> {
    return applyEdit(callback, 'edit')
  }

  function applyEdit(
    callback: (edit: EditorEdit<R>) => unknown,
    kind: 'edit' | 'suggestion'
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

      const { transaction } = draft
      if (
        transaction.doc.eq(editor.state.doc) &&
        transaction.selection.eq(editor.state.selection)
      ) {
        return false
      }

      if (transaction.docChanged) closeHistory(transaction)
      editor.view.dispatch(transaction.setMeta('tfmEdit', kind))

      if (transaction.docChanged && !editor.isDestroyed) {
        editor.view.dispatch(closeHistory(editor.state.tr))
      }

      return true
    }

    function fail(error: unknown): false {
      close()

      if (request.signal.aborted && error === request.signal.reason) {
        return false
      }

      throw error
    }

    try {
      const result = callback(draft.edit)

      if (
        result &&
        typeof result === 'object' &&
        'then' in result &&
        typeof result.then === 'function'
      ) {
        return Promise.resolve(result).then(commit, fail)
      }
    } catch (error) {
      return fail(error)
    }

    return commit()
  }

  const commands: EditorCommands<R> = {
    edit,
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
      applyEdit(callback, 'suggestion'),
    initialize() {
      current = snapshots(access.editor().state)
    },
    get snapshot() {
      return current
    },
    update(transaction: Transaction) {
      if (current) {
        publish(snapshots(access.editor().state, current), origin(transaction))
      }
    },
    open(key: DocumentKey | undefined) {
      snapshots = createSnapshots<R>(key)
      publish(snapshots(access.editor().state), 'external')
    },
    invalidate
  }
}
