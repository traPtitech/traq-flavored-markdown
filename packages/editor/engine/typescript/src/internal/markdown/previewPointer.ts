import { TextSelection } from '@tiptap/pm/state'
import type { EditorProps, EditorView } from '@tiptap/pm/view'

import { toDocumentPosition } from '../input/coordinates.js'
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

export const previewPointer = {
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
    }
  }
} satisfies EditorProps
