import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import type { ReferenceCodec } from '@traq-flavored-markdown/editor-core'

import type { EditorDocumentInput } from '../state.js'
import type { DocumentLifetime } from './documentLifetime.js'
import {
  prepareInputDocument,
  replaceInputDocument,
  sourceToContent
} from './input/document.js'
import type { createPasteQueue } from './input/paste.js'
import { assertSingleLine } from './input/singleLine.js'
import type { createMountSession } from './mountSession.js'

type PendingDocument =
  ({ kind: 'open' } & EditorDocumentInput) | { kind: 'replace'; source: string }

export function createDocumentSession<R>(options: {
  editor: () => Editor
  singleLine: boolean
  lifetime: DocumentLifetime
  mountSession: ReturnType<typeof createMountSession<R>>
  codec: ReferenceCodec<R>
  invalidateEdits: () => void
  closeSuggestions: () => void
  settleSuggestions: () => void
  createPastes: () => ReturnType<typeof createPasteQueue<R>>
  resetInput: () => void
  publish: () => void
  disposeEditor: () => void
}) {
  const { mountSession, codec, lifetime } = options
  const { generation } = lifetime
  let pastes: ReturnType<typeof createPasteQueue<R>> | undefined
  let pending: PendingDocument | undefined

  function cancelInteractions() {
    const previous = generation()
    const previousPastes = pastes
    pastes = undefined

    try {
      options.invalidateEdits()
      if (previous === generation()) options.closeSuggestions()
    } finally {
      previousPastes?.cancelAll()
    }
  }

  function unmount() {
    options.resetInput()
    lifetime.rotate(cancelInteractions)
  }

  function openDocument({ key, source }: EditorDocumentInput) {
    if (mountSession.disposed()) return
    if (options.singleLine) assertSingleLine(source)

    if (!mountSession.mounted) {
      pending = { kind: 'open', key, source }
      return
    }

    const previous = generation()
    const state = prepareInputDocument(
      options.editor(),
      sourceToContent(source, codec)
    )
    if (previous !== generation()) return

    pending = undefined
    const installed = lifetime.rotate(cancelInteractions, () => {
      const installing = generation()

      try {
        mountSession.installDocument(state)
      } catch (error) {
        // A failed view update can already have replaced the document and history.
        if (generation() === installing) options.disposeEditor()
        throw error
      }

      return key
    })
    if (!installed) return

    const next = generation()

    lifetime.publish(() => {
      options.resetInput()
      options.publish()
      if (generation() === next) mountSession.events?.onLayoutChange?.()
    })
  }

  function replaceSource(source: string) {
    if (mountSession.disposed()) return
    if (options.singleLine) assertSingleLine(source)

    if (!lifetime.active()) return

    // Mount callbacks can run before the queued document has been installed.
    if (pending?.kind === 'open') {
      pending = { ...pending, source }
      return
    }

    if (!mountSession.mounted || mountSession.composition.isComposing()) {
      pending = { kind: 'replace', source }
      return
    }

    pending = undefined
    const previous = generation()
    if (
      !replaceInputDocument(options.editor(), source, codec) ||
      previous !== generation()
    ) {
      return
    }

    options.closeSuggestions()
    if (previous === generation()) mountSession.events?.onLayoutChange?.()
  }

  function flushPendingDocument() {
    if (!pending) return false

    const previous = generation()
    const update = pending
    pending = undefined

    if (update.kind === 'open') {
      openDocument(update)
    } else {
      replaceSource(update.source)
    }

    return previous !== generation()
  }

  function settleComposition() {
    const previous = generation()
    pastes?.settle()
    if (previous !== generation()) return

    options.settleSuggestions()
    if (previous !== generation()) return

    // The caller of replaceSource has already returned by the time the IME settles.
    const report = lifetime.captureError('replaceSource')

    try {
      flushPendingDocument()
    } catch (cause) {
      report(cause)
    }

    if (previous !== generation()) return
    mountSession.syncAttributes()

    if (previous === generation()) lifetime.compositionEnd.emit()
  }

  return {
    settleComposition,
    openDocument,
    replaceSource,
    flushPendingDocument,
    unmount,
    cancelInteractions,
    undoPending: () => pastes?.undoPending() ?? false,
    mapPastes(transaction: Transaction, appended: readonly Transaction[]) {
      return pastes?.map(transaction, appended)
    },
    get pastes() {
      return (pastes ??= options.createPastes())
    },
    dispose() {
      pending = undefined
      lifetime.dispose()
      pastes?.cancelAll()
      pastes = undefined
    }
  }
}
