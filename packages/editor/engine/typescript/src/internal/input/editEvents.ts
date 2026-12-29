import type { Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import { isComposingInput } from './composition.js'
import { inputLifecycleKey } from './lifecycle.js'

function acceptsEdit(
  view: EditorView,
  event: InputEvent | KeyboardEvent,
  pending?: () => boolean
) {
  return (
    !event.defaultPrevented &&
    view.editable &&
    !isComposingInput(view, event, pending) &&
    !inputLifecycleKey.getState(view.state)?.composing
  )
}

export function acceptsBeforeInput(
  view: EditorView,
  event: InputEvent,
  pending?: () => boolean
) {
  return event.cancelable && acceptsEdit(view, event, pending)
}

export function acceptsEditingKey(view: EditorView, event: KeyboardEvent) {
  return (
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    acceptsEdit(view, event)
  )
}

export function dispatchInputTransaction(
  view: EditorView,
  event: Event,
  transaction: Transaction
) {
  event.preventDefault()
  view.dispatch(transaction)
  return true
}
