import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection
} from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import type { DocumentRange } from '../input/coordinates.js'
import {
  acceptsBeforeInput,
  acceptsEditingKey,
  dispatchInputTransaction
} from '../input/editEvents.js'
import { asHistoryStep } from '../input/history.js'
import {
  inputLifecycleKey,
  inputLifecycleMetadata
} from '../input/lifecycle.js'
import { transactionMetadata } from '../input/metadata.js'
import { syncInputSelection } from '../input/selection.js'
import { markdownIndent } from './indent.js'

export type MarkdownListCompletion = DocumentRange & {
  text: string
  continuation: string
  child: string
}

export const markdownListInputKey = new PluginKey<
  MarkdownListCompletion | undefined
>('markdownListInput')

export const markdownListMetadata =
  transactionMetadata<MarkdownListCompletion | null>(markdownListInputKey)

const changeMarkdownListCompletion = (
  state: EditorState,
  action: 'continue' | 'nest'
) => {
  const completion = markdownListInputKey.getState(state)

  if (
    !completion ||
    !state.selection.empty ||
    state.selection.head !== completion.to ||
    state.doc.textBetween(completion.from, completion.to) !== completion.text
  ) {
    return
  }

  const text =
    action === 'continue' ? completion.continuation : completion.child

  const transaction = state.tr.insertText(text, completion.from, completion.to)

  transaction.setSelection(
    TextSelection.create(transaction.doc, completion.from + text.length)
  )

  return markdownListMetadata.set(transaction, null).scrollIntoView()
}

function handleListEdit(
  view: EditorView,
  event: KeyboardEvent | InputEvent,
  action: 'continue' | 'indent' | 'outdent'
) {
  if (!inputLifecycleKey.getState(view.state)?.markdown) return false
  if (action === 'continue' && !markdownListInputKey.getState(view.state)) {
    return false
  }

  const state = syncInputSelection(view, event)
  if (!state) return true

  if (
    !inputLifecycleKey.getState(state)?.markdown ||
    view.composing ||
    inputLifecycleKey.getState(state)?.composing
  ) {
    event.preventDefault()
    return true
  }

  const transaction =
    action === 'continue'
      ? changeMarkdownListCompletion(state, 'continue')
      : indentListItem(state, action)
  if (!transaction) return false

  // Tab はインデントが変わらない場合もエディタ内にフォーカスを保つ。
  if (!transaction.docChanged) return true

  return dispatchInputTransaction(view, event, asHistoryStep(transaction))
}

function indentListItem(state: EditorState, action: 'indent' | 'outdent') {
  const completion =
    action === 'indent'
      ? changeMarkdownListCompletion(state, 'nest')
      : undefined

  return completion ?? markdownIndent(state, action)
}

/** 空の項目の補完操作と、Markdown 入力欄の Tab 編集を扱う。 */
export const markdownListInput = () =>
  new Plugin<MarkdownListCompletion | undefined>({
    key: markdownListInputKey,

    state: {
      init: () => undefined,

      apply: (transaction, previous, oldState) => {
        const completion = markdownListMetadata.get(transaction)
        if (completion !== undefined) return completion ?? undefined

        const lifecycleChange = inputLifecycleMetadata.get(transaction)

        if (
          transaction.docChanged ||
          !transaction.selection.eq(oldState.selection) ||
          lifecycleChange?.markdown === false ||
          lifecycleChange?.focused === false ||
          lifecycleChange?.composing === true
        ) {
          return undefined
        }

        return previous
      }
    },

    props: {
      handleKeyDown: (view, event) => {
        if (!acceptsEditingKey(view, event)) return false

        if (event.key === 'Tab') {
          return handleListEdit(
            view,
            event,
            event.shiftKey ? 'outdent' : 'indent'
          )
        }

        if (event.key !== 'Backspace' || event.shiftKey) return false
        return handleListEdit(view, event, 'continue')
      },

      handleDOMEvents: {
        beforeinput: (view, event) => {
          if (
            event.inputType !== 'deleteContentBackward' ||
            !acceptsBeforeInput(view, event)
          ) {
            return false
          }

          return handleListEdit(view, event, 'continue')
        }
      }
    }
  })
