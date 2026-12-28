import { type Editor, Extension } from '@tiptap/core'
import { closeHistory, history, redo, undo } from '@tiptap/pm/history'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import { compositionSafeShortcuts, isComposingInput } from './composition.js'

/** Keep each document edit separate from typing on either side of it. */
export function dispatchEdit(editor: Editor, transaction: Transaction) {
  if (editor.isDestroyed || transaction.before !== editor.state.doc) {
    return false
  }

  const view = editor.view
  if (transaction.docChanged) closeHistory(transaction)
  view.dispatch(transaction)

  if (transaction.docChanged && !editor.isDestroyed && editor.view === view) {
    view.dispatch(closeHistory(editor.state.tr))
  }

  return true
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
      // Handle native history gestures before the history plugin can skip a reservation.
      const gestures = new Plugin({
        props: {
          handleDOMEvents: {
            beforeinput(view, event) {
              const { inputType } = event
              if (inputType !== 'historyUndo' && inputType !== 'historyRedo') {
                return false
              }

              if (
                !view.editable ||
                !event.cancelable ||
                isComposingInput(view, event, isComposing)
              ) {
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

      return [gestures, history()]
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
