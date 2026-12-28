import { TextSelection } from '@tiptap/pm/state'
import type { EditorProps, EditorView } from '@tiptap/pm/view'

import { isComposingInput } from '../input/composition.js'
import { toDocumentPosition } from '../input/coordinates.js'
import {
  currentInputSelection,
  syncInputSelection
} from '../input/selection.js'
import { deleteMarkdownSource, enterMarkdownSource } from './editing.js'
import { markdownPreviewMetadata, readyPreview } from './previewState.js'

function pointerPreview(view: EditorView, event: MouseEvent) {
  if (
    view.editable &&
    !view.composing &&
    event.button === 0 &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  ) {
    return readyPreview(view.state)
  }
}

const clickedWidget = (view: EditorView, event: MouseEvent) => {
  const preview = pointerPreview(view, event)
  if (!preview) return

  const widget =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>('.markdown-input-rendered')
      : null

  return widget && view.dom.contains(widget) ? { widget, preview } : undefined
}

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
  handleClick: (view, position, event) => {
    const preview = pointerPreview(view, event)
    if (!preview) return false

    // Chromium は原文が隠れていると、直後の空白も装飾の先頭に割り当てる。
    let caret = position

    for (const widget of view.dom.querySelectorAll(
      '.markdown-input-rendered'
    )) {
      if (view.posAtDOM(widget, 0) !== caret) continue

      const format = preview.widgets.find(
        format => toDocumentPosition(format.from) === caret
      )
      if (!format) continue

      // 画像がインラインの span より高い場合も、行の上下までクリックを拾う。
      const box = (
        widget.querySelector('img') ?? widget
      ).getBoundingClientRect()

      const { direction, lineHeight } = getComputedStyle(widget)

      const padding = Math.max(
        0,
        ((Number.parseFloat(lineHeight) || 0) - box.height) / 2
      )

      if (
        event.clientY < Math.floor(box.top - padding) ||
        event.clientY > Math.ceil(box.bottom + padding)
      ) {
        continue
      }

      if (
        direction === 'rtl'
          ? event.clientX > box.left
          : event.clientX < box.right
      ) {
        continue
      }

      caret = toDocumentPosition(format.to)
    }

    if (caret === position) return false

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, caret))
    )

    view.focus()
    return true
  },

  handleKeyDown: (view, event) => {
    const preview = readyPreview(view.state)

    if (
      !preview ||
      !view.editable ||
      isComposingInput(view, event) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return false
    }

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
    mousedown: (view, event) => {
      if (!clickedWidget(view, event)) return false

      event.preventDefault()
      return true
    },

    click: (view, event) => {
      const clicked = clickedWidget(view, event)
      if (!clicked) return false

      const { widget, preview } = clicked
      const position = view.posAtDOM(widget, 0)
      const format = preview.widgets.find(
        format => toDocumentPosition(format.content.from) === position
      )

      if (!format) return false

      const { left, width } = widget.getBoundingClientRect()
      const rtl = getComputedStyle(widget).direction === 'rtl'
      const rightHalf = event.clientX >= left + width / 2
      const after = event.detail > 0 && rightHalf !== rtl
      const caret = toDocumentPosition(after ? format.to : format.from)

      view.dispatch(
        markdownPreviewMetadata.set(
          view.state.tr.setSelection(
            TextSelection.create(view.state.doc, caret)
          ),
          { revealed: [{ from: format.from, to: format.to }] }
        )
      )

      view.focus()
      event.preventDefault()

      return true
    },

    beforeinput: (view, event) => {
      const preview = readyPreview(view.state)

      if (
        !preview ||
        !view.editable ||
        isComposingInput(view, event) ||
        !event.cancelable
      ) {
        return false
      }

      if (
        event.inputType === 'insertText' &&
        event.data !== null &&
        view.state.selection.from >= 1 &&
        view.state.selection.to < view.state.doc.content.size
      ) {
        // クリック直後は選択範囲の通知より beforeinput が先に届くことがある。
        const target = event.getTargetRanges?.()[0]
        const selection = currentInputSelection(view)

        const { from, to } = target
          ? {
              from: view.posAtDOM(target.startContainer, target.startOffset),
              to: view.posAtDOM(target.endContainer, target.endOffset)
            }
          : selection

        const current = syncPreviewSelection(view, event, selection)
        if (!current) return true

        const transaction = current.state.tr.insertText(event.data, from, to)

        transaction.setSelection(
          TextSelection.create(transaction.doc, from + event.data.length)
        )

        view.dispatch(transaction.scrollIntoView())
        event.preventDefault()

        return true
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

  view.dispatch(result.transaction)
  event.preventDefault()

  return true
}
