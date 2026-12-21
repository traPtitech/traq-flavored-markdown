import type { Editor } from '@tiptap/core'
import type { EditorProps, EditorView } from '@tiptap/pm/view'

import { partsToDisplayText } from '../../projection.js'
import type { EditorClipboard, InputPart } from '../../types.js'
import { type DocumentRange, inputRange } from './coordinates.js'
import { contentToParts } from './document.js'
import { editInput } from './editOperation.js'
import type { createPasteQueue } from './paste.js'
import { currentInputSelection } from './selection.js'
import { editorTextBetween } from './text.js'

export const inputDataTransfer = <R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  label: (reference: R) => string
  clipboard: EditorClipboard<R> | undefined

  insertParts: (parts: readonly InputPart<R>[], range?: DocumentRange) => void

  insertText: (text: string, range?: DocumentRange) => void
  pastes: ReturnType<typeof createPasteQueue>
}): NonNullable<EditorProps['handleDOMEvents']> => {
  const read = (data: Pick<DataTransfer, 'getData'>) =>
    options.clipboard?.read?.(data)

  const edit = (operation: () => void) => {
    const current = options.editor()
    if (!current || options.readonly()) return

    editInput(current, operation)
  }

  const copy = (view: EditorView, event: ClipboardEvent, cut: boolean) => {
    if (!event.clipboardData) return false

    const selection = currentInputSelection(view)
    if (selection.empty) return false

    const parts = contentToParts<R>(selection.content().content)

    if (options.clipboard?.write) {
      options.clipboard.write(event.clipboardData, parts)
    } else {
      event.clipboardData.setData(
        'text/plain',
        partsToDisplayText(parts, options.label)
      )
    }

    event.preventDefault()

    if (cut && !options.readonly()) {
      edit(() =>
        view.dispatch(
          view.state.tr
            .setSelection(selection)
            .deleteSelection()
            .scrollIntoView()
        )
      )
    }

    return true
  }

  return {
    copy: (view, event) => copy(view, event, false),
    cut: (view, event) => copy(view, event, true),

    paste: (view, event) => {
      const data = event.clipboardData

      if (!data || options.readonly()) return false

      const { doc } = view.state
      const range = inputRange(doc, currentInputSelection(view))
      const { from, to } = range

      const parts =
        read(data) ??
        (!options.singleLine() && !data.files?.length
          ? options.clipboard?.fromText?.(
              data.getData('text/plain'),
              editorTextBetween(doc, 1, from),
              editorTextBetween(doc, to)
            )
          : undefined)

      if (parts) {
        event.preventDefault()
        edit(() => options.insertParts(parts, range))

        return true
      }

      if (
        options.clipboard?.preparePaste &&
        options.pastes.prepare(
          view,
          range,
          event,
          options.clipboard.preparePaste
        )
      ) {
        event.preventDefault()
        return true
      }

      event.preventDefault()
      const text = data.getData('text/plain')
      if (text) edit(() => options.insertText(text, range))

      return true
    },

    drop: (view, event) => {
      if (
        view.dragging ||
        options.readonly() ||
        !event.dataTransfer?.types.includes('text/plain')
      ) {
        return false
      }

      const position = view.posAtCoords({
        left: event.clientX,
        top: event.clientY
      })?.pos

      if (position === undefined) return false

      const range = inputRange(view.state.doc, { from: position, to: position })
      event.preventDefault()

      const parts = read(event.dataTransfer)

      if (parts) {
        edit(() => options.insertParts(parts, range))
      } else {
        const text = event.dataTransfer.getData('text/plain')
        edit(() => options.insertText(text, range))
      }

      return true
    }
  }
}
