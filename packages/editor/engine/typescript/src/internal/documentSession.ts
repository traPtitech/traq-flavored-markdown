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
import type { createPasteQueue } from './input/paste.js'

type Operation = EditorErrorEvent['operation']
export type CaptureError = (operation: Operation) => (cause: unknown) => void

type PendingDocument =
  ({ kind: 'open' } & EditorDocumentInput) | { kind: 'replace'; source: string }

interface Generation {
  state: 'installing' | 'active' | 'disposed'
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
  mountSession: ReturnType<typeof createEditorSession<R>>
  codec: ReferenceCodec<R>
  key: DocumentKey | undefined
  invalidateEdits: () => void
  closeSuggestions: () => void
  settleSuggestions: () => void
  createPastes: () => ReturnType<typeof createPasteQueue<R>>
  isComposing: () => boolean
  resetComposition: () => void
  publish: (key: DocumentKey | undefined) => void
}) {
  const { mountSession, codec } = options
  let current: Generation = {
    state: 'active',
    key: options.key,
    report: mountSession.errors.emit
  }
  let pastes: ReturnType<typeof createPasteQueue<R>> | undefined
  let pending: PendingDocument | undefined

  function cancelPending() {
    const previous = current
    const previousPastes = pastes
    pastes = undefined

    try {
      options.invalidateEdits()
      if (previous === current) options.closeSuggestions()
    } finally {
      previousPastes?.cancelAll()
    }
  }

  // An abort handler may synchronously open another document, even with the same key.
  function rotate(install?: (next: Generation) => void) {
    deactivate()
    const next: Generation = { state: 'installing', key: current.key }
    current = next

    try {
      cancelPending()
      if (current === next) install?.(next)
    } finally {
      if (current === next && !mountSession.disposed()) {
        next.state = 'active'
        next.report = mountSession.errors.emit
      }
    }

    return next
  }

  function deactivate() {
    current.state = 'disposed'
    delete current.report
  }

  function unmount() {
    options.resetComposition()
    rotate()
  }

  function openDocument({ key, source }: EditorDocumentInput) {
    if (mountSession.disposed()) return

    if (!mountSession.mounted) {
      pending = { kind: 'open', key, source }
      return
    }

    const previous = current
    const state = prepareInputDocument(
      options.editor(),
      sourceToContent(source, codec)
    )
    if (previous !== current) return

    pending = undefined
    const next = rotate(generation => {
      mountSession.installDocument(state)
      generation.key = key
    })
    if (current !== next) return

    options.resetComposition()
    options.publish(key)
    if (current === next) mountSession.events?.onLayoutChange?.()
  }

  function replaceSource(source: string) {
    if (mountSession.disposed()) return

    if (!mountSession.mounted || options.isComposing()) {
      pending =
        pending?.kind === 'open'
          ? { ...pending, source }
          : { kind: 'replace', source }

      return
    }

    pending = undefined
    const previous = current
    if (
      !replaceInputDocument(options.editor(), source, codec) ||
      previous !== current
    ) {
      return
    }

    options.closeSuggestions()
    if (previous === current) mountSession.events?.onLayoutChange?.()
  }

  function flush() {
    if (!pending) return false

    const previous = current
    const update = pending
    pending = undefined

    if (update.kind === 'open') {
      openDocument(update)
    } else {
      replaceSource(update.source)
    }

    return previous !== current
  }

  function settleComposition() {
    const previous = current
    pastes?.settle()
    if (previous !== current) return

    options.settleSuggestions()
    if (previous !== current) return

    // The caller of replaceSource has already returned by the time the IME settles.
    try {
      flush()
    } catch (cause) {
      reporter(previous, 'replaceSource')(cause)
    }

    if (previous !== current) return
    mountSession.syncAttributes()

    if (previous === current) mountSession.compositionEnd.emit()
  }

  return {
    settleComposition,
    openDocument,
    replaceSource,
    flush,
    unmount,
    cancelPending,
    generation: () => current,
    active: () => current.state === 'active',
    get pastes() {
      return (pastes ??= options.createPastes())
    },
    captureError: (operation: Operation) => reporter(current, operation),
    dispose() {
      pending = undefined
      deactivate()
      pastes?.cancelAll()
      pastes = undefined
    }
  }
}
