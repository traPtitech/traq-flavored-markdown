import type { Editor } from '@tiptap/core'
import type { EditorProps, EditorView } from '@tiptap/pm/view'

import type { EditorClipboard } from '../../clipboard.js'
import { partsToDisplayText } from '../../projection.js'
import type { EditorSnapshot } from '../../types.js'
import type { CaptureError } from '../documentLifetime.js'
import { type DocumentRange, clampDocumentRange } from './coordinates.js'
import { contentToParts } from './document.js'
import { dispatchEdit } from './history.js'
import type { createPasteQueue } from './paste.js'
import { currentInputSelection, syncInputSelection } from './selection.js'

export const inputDataTransfer = <R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  label: (reference: R) => string
  clipboard: EditorClipboard<R> | undefined
  pastes: ReturnType<typeof createPasteQueue<R>>
  generation: () => object
  snapshot: () => EditorSnapshot<R>
  captureError: CaptureError
}): NonNullable<EditorProps['handleDOMEvents']> => {
  const copy = (view: EditorView, event: ClipboardEvent, cut: boolean) => {
    const data = event.clipboardData
    if (!data) return false

    const selection = currentInputSelection(view)
    if (selection.empty) return false

    event.preventDefault()
    const generation = options.generation()
    const report = options.captureError('copy')

    try {
      const parts = contentToParts<R>(selection.content().content)
      const text = partsToDisplayText(parts, options.label)
      data.setData('text/plain', text)
      options.clipboard?.copy?.({ parts, text, data })
    } catch (error) {
      report(error)
      return true
    }

    const current = options.editor()

    if (
      cut &&
      generation === options.generation() &&
      current &&
      !current.isDestroyed &&
      !options.readonly() &&
      selection.$from.doc === view.state.doc
    ) {
      const state = syncInputSelection(view, event, selection)

      if (state && generation === options.generation() && !options.readonly()) {
        dispatchEdit(
          current,
          state.tr.deleteSelection().scrollIntoView(),
          'input'
        )
      }
    }

    return true
  }

  function transfer(
    view: EditorView,
    data: DataTransfer,
    range: DocumentRange
  ) {
    const snapshot = options.snapshot()
    const text = data.getData('text/plain')
    const files = Array.from(data.files ?? [])
    const { clipboard } = options

    const handOffFiles = () => {
      if (!files.length || !clipboard?.files) return

      const report = options.captureError('files')

      try {
        const result = clipboard.files({ files, snapshot })
        if (result) void result.catch(report)
      } catch (error) {
        report(error)
      }
    }

    if (!text && !clipboard?.paste) return handOffFiles()

    // Reserve the target first, but let the host capture its draft before a synchronous edit.
    options.pastes.prepare(view, range, text, signal => {
      handOffFiles()
      if (signal.aborted) return ''

      return clipboard?.paste?.({ text, data, snapshot, signal })
    })
  }

  return {
    copy: (view, event) => copy(view, event, false),
    cut: (view, event) => copy(view, event, true),

    paste: (view, event) => {
      const data = event.clipboardData
      if (!data || options.readonly()) return false

      event.preventDefault()
      const generation = options.generation()
      const state = syncInputSelection(view, event)

      if (state && generation === options.generation() && !options.readonly()) {
        transfer(view, data, clampDocumentRange(state.doc, state.selection))
      }

      return true
    },

    drop: (view, event) => {
      const data = event.dataTransfer
      if (view.dragging || options.readonly() || !data) return false

      const position = view.posAtCoords({
        left: event.clientX,
        top: event.clientY
      })?.pos

      if (position === undefined) return false

      const range = clampDocumentRange(view.state.doc, {
        from: position,
        to: position
      })

      event.preventDefault()
      transfer(view, data, range)
      return true
    }
  }
}
