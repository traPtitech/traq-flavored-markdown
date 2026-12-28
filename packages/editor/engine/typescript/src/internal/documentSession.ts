import type { Editor } from '@tiptap/core'

import type {
  DocumentKey,
  EditorDocumentInput,
  EditorErrorEvent
} from '../lifecycle.js'
import type { ReferenceCodec } from '../types.js'
import type { createEditorSession } from './editorSession.js'
import {
  prepareInputDocument,
  replaceInputDocument,
  sourceToContent
} from './input/document.js'

type Operation = EditorErrorEvent['operation']
export type CaptureError = (operation: Operation) => (cause: unknown) => void

interface Generation {
  key: DocumentKey | undefined
  report?: (event: EditorErrorEvent) => void
}

// A file handoff may outlive the editor. Retain only its detachable reporter.
function reporter(generation: Generation, operation: Operation) {
  return (cause: unknown) => {
    generation.report?.(
      Object.freeze({ operation, documentKey: generation.key, cause })
    )
  }
}

export function createDocumentSession<R>(options: {
  editor: () => Editor
  dom: ReturnType<typeof createEditorSession<R>>
  codec: ReferenceCodec<R>
  key: DocumentKey | undefined
  invalidateEdits: () => void
  closeSuggestions: () => void
  cancelPastes: () => void
  resetComposition: () => void
  publish: (key: DocumentKey | undefined) => void
}) {
  const { dom, codec } = options
  let current: Generation = { key: options.key, report: dom.errors.emit }
  let pending: EditorDocumentInput | string | undefined

  function cancelPending() {
    const previous = current
    options.invalidateEdits()
    if (previous !== current) return

    try {
      options.closeSuggestions()
    } finally {
      if (previous === current) options.cancelPastes()
    }
  }

  // An abort handler may synchronously open another document, even with the same key.
  function rotate(install?: (next: Generation) => void) {
    delete current.report
    const next: Generation = { key: current.key }
    current = next

    try {
      cancelPending()
      if (current === next) install?.(next)
    } finally {
      if (current === next && !dom.disposed()) next.report = dom.errors.emit
    }

    return next
  }

  function unmount() {
    options.resetComposition()
    rotate()
  }

  function openDocument({ key, source }: EditorDocumentInput) {
    if (dom.disposed()) return

    if (!dom.mounted) {
      pending = { key, source }
      return
    }

    const previous = current
    const state = prepareInputDocument(
      options.editor(),
      sourceToContent(source, codec)
    )
    if (previous !== current) return

    const next = rotate(generation => {
      dom.installDocument(state)
      generation.key = key
    })
    if (current !== next) return

    options.resetComposition()
    options.publish(key)
    if (current === next) dom.events?.onLayoutChange?.()
  }

  function replaceSource(source: string) {
    if (dom.disposed()) return

    if (!dom.mounted) {
      pending = typeof pending === 'object' ? { ...pending, source } : source
      return
    }

    const previous = current
    if (
      !replaceInputDocument(options.editor(), source, codec) ||
      previous !== current
    ) {
      return
    }

    options.closeSuggestions()
    if (previous === current) dom.events?.onLayoutChange?.()
  }

  function flush() {
    const previous = current
    const update = pending
    pending = undefined

    if (typeof update === 'object') {
      openDocument(update)
    } else if (update !== undefined) {
      replaceSource(update)
    }

    return previous !== current
  }

  return {
    openDocument,
    replaceSource,
    flush,
    unmount,
    cancelPending,
    generation: () => current,
    active: () => !!current.report,
    captureError: (operation: Operation) => reporter(current, operation),
    dispose() {
      pending = undefined
      delete current.report
    }
  }
}
