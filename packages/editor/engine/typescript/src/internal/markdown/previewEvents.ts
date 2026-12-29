import { TextSelection } from '@tiptap/pm/state'
import type { EditorProps, EditorView } from '@tiptap/pm/view'

import {
  acceptsBeforeInput,
  acceptsEditingKey,
  dispatchInputTransaction
} from '../input/editEvents.js'
import {
  currentInputSelection,
  inputTargetRange,
  syncInputSelection
} from '../input/selection.js'
import { deleteMarkdownSource, enterMarkdownSource } from './editing.js'
import { previewPointer } from './previewPointer.js'
import { markdownPreviewMetadata, readyPreview } from './previewState.js'

function syncPreviewSelection(
  view: EditorView,
  event: Event,
  selection = currentInputSelection(view)
) {
  const state = syncInputSelection(view, event, selection)
  if (!state) return

  const preview = readyPreview(state)
  if (!preview || view.composing) {
    event.preventDefault()
    return
  }

  return { state, preview }
}

function deleteAtInputSelection(
  view: EditorView,
  event: Event,
  direction: 'backward' | 'forward'
) {
  if (!(view.state.selection instanceof TextSelection)) return false

  const current = syncPreviewSelection(view, event)
  if (!current) return true

  const result = deleteMarkdownSource(current.state, current.preview, direction)

  return result ? dispatchMarkdownEdit(view, event, result) : false
}

export const markdownPreviewEvents: EditorProps = {
  handleClick: previewPointer.handleClick,

  handleKeyDown: (view, event) => {
    const preview = readyPreview(view.state)

    if (!preview || !acceptsEditingKey(view, event)) return false

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const result = enterMarkdownSource(
        view.state,
        preview,
        event.key === 'ArrowLeft' ? 'backward' : 'forward',
        event.shiftKey
      )

      return result ? dispatchMarkdownEdit(view, event, result) : false
    }

    if (
      !event.shiftKey &&
      (event.key === 'Backspace' || event.key === 'Delete')
    ) {
      return deleteAtInputSelection(
        view,
        event,
        event.key === 'Backspace' ? 'backward' : 'forward'
      )
    }

    return false
  },

  handleDOMEvents: {
    ...previewPointer.handleDOMEvents,

    beforeinput: (view, event) => {
      if (!acceptsBeforeInput(view, event) || !readyPreview(view.state)) {
        return false
      }

      if (
        event.inputType === 'insertText' &&
        event.data !== null &&
        view.state.selection.from >= 1 &&
        view.state.selection.to < view.state.doc.content.size
      ) {
        const selection = currentInputSelection(view)
        const target = inputTargetRange(view, event, selection)
        if (!target) {
          event.preventDefault()
          return true
        }

        const current = syncPreviewSelection(view, event, selection)
        if (!current) return true

        const { from, to } = target
        const transaction = current.state.tr.insertText(event.data, from, to)

        transaction.setSelection(
          TextSelection.create(transaction.doc, from + event.data.length)
        )

        return dispatchInputTransaction(
          view,
          event,
          transaction.scrollIntoView()
        )
      }

      if (
        event.inputType !== 'deleteContentBackward' &&
        event.inputType !== 'deleteContentForward'
      ) {
        return false
      }

      return deleteAtInputSelection(
        view,
        event,
        event.inputType === 'deleteContentBackward' ? 'backward' : 'forward'
      )
    }
  }
}

const dispatchMarkdownEdit = (
  view: EditorView,
  event: Event,
  result: NonNullable<ReturnType<typeof deleteMarkdownSource>>
) => {
  if (result.revealed) {
    markdownPreviewMetadata.set(result.transaction, {
      revealed: result.revealed
    })
  }

  return dispatchInputTransaction(view, event, result.transaction)
}
