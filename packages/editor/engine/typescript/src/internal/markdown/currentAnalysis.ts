import type { Editor } from '@tiptap/core'

import type { EditorAnalysisState, MarkdownServices } from '../../types.js'
import {
  currentAnalysisFailure,
  documentAnalysisResult,
  resetDocumentAnalysis
} from './analysis.js'
import { getMarkdownServices, refreshMarkdown } from './services.js'

export function createAnalysisAccess(options: {
  editor: () => Editor
  services: MarkdownServices | undefined
  isComposing: () => boolean
}) {
  const reported = new WeakSet<object>()
  const analyze = options.services?.analyze

  function reportFailure() {
    if (!analyze) return
    const { state } = options.editor()
    const failure = currentAnalysisFailure(state.doc, analyze)
    if (!failure || reported.has(failure)) return

    reported.add(failure)
    getMarkdownServices(state)?.reportError?.(failure.error)
  }

  function refresh() {
    const editor = options.editor()
    if (!analyze || editor.isDestroyed || options.isComposing()) return

    resetDocumentAnalysis(editor.state.doc, analyze)
    editor.view.dispatch(refreshMarkdown.set(editor.state.tr, true))
  }

  function read(): EditorAnalysisState {
    const editor = options.editor()
    if (!analyze || editor.isDestroyed) return { status: 'unavailable' }
    if (options.isComposing()) return { status: 'pending' }

    const { doc } = editor.state
    const result = documentAnalysisResult(doc, analyze)
    if (result.status === 'ready') {
      return { status: 'ready', value: result.value }
    }

    reportFailure()

    return {
      status: 'failed',
      error: result.error,
      retry() {
        if (
          editor.isDestroyed ||
          options.isComposing() ||
          editor.state.doc !== doc ||
          currentAnalysisFailure(doc, analyze) !== result
        ) {
          return false
        }

        refresh()
        // In source mode the view may not request analysis itself.
        read()
        return true
      }
    }
  }

  return { read, refresh, reportFailure }
}
