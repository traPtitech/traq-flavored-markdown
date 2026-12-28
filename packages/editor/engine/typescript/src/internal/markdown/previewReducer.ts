import type { StateField } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'

import {
  inputLifecycleKey,
  inputLifecycleMetadata
} from '../input/lifecycle.js'
import { documentAnalysisResult } from './analysis.js'
import { buildMarkdownDecorations, mergeSyntaxRanges } from './decorations.js'
import { markdownSourceRangesAt, retainMarkdownSource } from './editing.js'
import { markdownFormats } from './formats.js'
import { type PreviewState, markdownPreviewMetadata } from './previewState.js'
import { refreshMarkdown, requireMarkdownServices } from './services.js'

export const markdownPreviewState: StateField<PreviewState> = {
  init: () => ({
    enabled: false,
    focused: false,
    composing: false,
    decorations: DecorationSet.empty,
    failedWidgets: new Set(),
    decorationCache: new Map(),
    syntax: [],
    formats: [],
    replacements: [],
    widgets: [],
    revealed: []
  }),

  apply: (transaction, previous, oldState, newState) => {
    const options = markdownPreviewMetadata.get(transaction)
    const refresh = refreshMarkdown.get(transaction)

    const lifecycle = inputLifecycleKey.getState(newState)

    const next = {
      ...previous,
      enabled: lifecycle?.markdown ?? false,
      focused: lifecycle?.focused ?? false,
      composing: lifecycle?.composing ?? false
    }

    if (options?.failedWidgets) {
      next.failedWidgets = new Set([
        ...previous.failedWidgets,
        ...options.failedWidgets
      ])
    }

    if (
      next.enabled &&
      !next.composing &&
      (transaction.docChanged ||
        !previous.enabled ||
        previous.composing ||
        refresh)
    ) {
      const result = documentAnalysisResult(
        transaction.doc,
        requireMarkdownServices(newState).analyze
      )

      next.formats =
        result.status === 'ready' ? markdownFormats(result.value) : []
      next.replacements = next.formats
        .filter(format => format.kind === 'rendered')
        .sort((a, b) => a.from - b.from || b.to - a.to)

      next.syntax = mergeSyntaxRanges(
        next.formats.flatMap(format => format.syntax)
      )
    }

    next.revealed =
      options?.revealed ??
      retainMarkdownSource(
        next.composing ? { ...previous, formats: [] } : previous,
        oldState,
        transaction
      )

    if (
      !next.enabled ||
      inputLifecycleMetadata.get(transaction)?.focused === false
    ) {
      next.revealed = []
    }

    const startingComposition = next.composing && !previous.composing

    if (next.enabled && startingComposition && oldState.selection.empty) {
      next.revealed = next.revealed.concat(
        markdownSourceRangesAt(previous.formats, oldState.selection.head)
      )
    }

    if (next.composing) {
      if (!next.enabled) {
        return {
          ...next,
          enabled: false,
          composing: true,
          compositionDecorations: undefined
        }
      }

      // 変換対象の DOM を作り直さず、開始時の装飾を文字の増減に追従させる。
      const compositionDecorations = (
        previous.compositionDecorations ??
        buildMarkdownDecorations(
          oldState,
          { ...previous, revealed: next.revealed },
          previous
        ).decorations
      ).map(transaction.mapping, transaction.doc)

      return { ...next, enabled: true, composing: true, compositionDecorations }
    }

    return {
      ...next,
      ...buildMarkdownDecorations(
        newState,
        next,
        refresh ? undefined : previous
      ),
      composing: false,
      compositionDecorations: undefined
    }
  }
}
