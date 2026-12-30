import { type Editor, Extension } from '@tiptap/core'
import {
  closeHistory,
  history,
  isHistoryTransaction,
  redo,
  undo
} from '@tiptap/pm/history'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import type { EditorChange } from '../../state.js'
import { compositionSafeShortcuts } from './composition.js'
import { acceptsBeforeInput } from './editEvents.js'
import { transactionMetadata } from './metadata.js'

type EditKind = 'edit' | 'suggestion' | 'external' | 'paste' | 'input'

const editKey = new PluginKey('inputEdit')
const editKind = transactionMetadata<EditKind>(editKey)

export function changeOrigin(transaction: Transaction): EditorChange['origin'] {
  const kind = editKind.get(transaction)
  if (kind === 'suggestion') return 'edit'
  if (kind) return kind
  if (isHistoryTransaction(transaction)) return 'history'
  if (transaction.getMeta('uiEvent') === 'paste') return 'paste'
  return 'input'
}

export const isSuggestionEdit = (transaction: Transaction) =>
  editKind.get(transaction) === 'suggestion'

export function asHistoryStep(
  transaction: Transaction,
  kind: EditKind = 'input'
) {
  editKind.set(transaction, kind)
  if (kind === 'external') transaction.setMeta('preventUpdate', true)
  if (kind === 'paste') transaction.setMeta('uiEvent', 'paste')

  return transaction.docChanged ? closeHistory(transaction) : transaction
}

export function dispatchEdit(
  editor: Editor,
  transaction: Transaction,
  kind: EditKind
) {
  if (editor.isDestroyed || transaction.before !== editor.state.doc) {
    return false
  }

  editor.view.dispatch(asHistoryStep(transaction, kind))
  return true
}

export function finishTyping(view: EditorView) {
  view.dispatch(closeHistory(view.state.tr))
}

export function undoInput(view: EditorView, undoPending?: () => boolean) {
  if (!view.editable || view.composing) return false

  return undoPending?.() || undo(view.state, view.dispatch)
}

export function redoInput(view: EditorView) {
  if (!view.editable || view.composing) return false

  return redo(view.state, view.dispatch)
}

export const inputHistoryExtension = (
  isComposing?: () => boolean,
  undoPending?: () => boolean
) =>
  Extension.create({
    name: 'inputHistory',

    addProseMirrorPlugins() {
      const inputHistory = new Plugin({
        key: editKey,

        // Close after normalization and before a change listener can start the next edit.
        appendTransaction(transactions, _previous, state) {
          if (transactions.some(tr => tr.docChanged && editKind.get(tr))) {
            return closeHistory(state.tr)
          }

          return null
        },

        // Handle native history gestures before the history plugin can skip a reservation.
        props: {
          handleDOMEvents: {
            beforeinput(view, event) {
              const { inputType } = event
              if (inputType !== 'historyUndo' && inputType !== 'historyRedo') {
                return false
              }

              if (!acceptsBeforeInput(view, event, isComposing)) {
                return true
              }

              event.preventDefault()
              if (inputType === 'historyUndo') undoInput(view, undoPending)
              else {
                redoInput(view)
              }

              return true
            }
          }
        }
      })

      return [inputHistory, history()]
    },

    addKeyboardShortcuts() {
      return compositionSafeShortcuts(
        {
          'Mod-z': () => undoInput(this.editor.view, undoPending),
          'Mod-Shift-z': () => redoInput(this.editor.view),
          'Mod-y': () => redoInput(this.editor.view)
        },
        isComposing
      )
    }
  })
