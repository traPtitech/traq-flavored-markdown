import type { EditorState, StateField, Transaction } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'

import { documentToProjectedRange } from '../input/coordinates.js'
import {
  inputLifecycleKey,
  inputLifecycleMetadata
} from '../input/lifecycle.js'
import { documentAnalysisResult } from './analysis.js'
import { buildMarkdownDecorations } from './decorations.js'
import {
  mapMarkdownSource,
  markdownSourceRangesAt,
  openedMarkdownSource
} from './editing.js'
import { type MarkdownLayout, markdownLayout } from './formats.js'
import { type PreviewState, markdownPreviewMetadata } from './previewState.js'
import { refreshMarkdown, requireMarkdownServices } from './services.js'

const disabled: PreviewState = {
  phase: 'disabled',
  decorations: DecorationSet.empty,
  revealed: []
}

function analyzeLayout(state: EditorState): MarkdownLayout {
  const services = requireMarkdownServices(state)
  const result = documentAnalysisResult(state.doc, services.analyze)

  return result.status === 'ready'
    ? markdownLayout(result.value)
    : { formats: [], replacements: [], syntax: [] }
}

// 変換対象の DOM を保ち、変換中は原文の範囲と装飾の位置だけを更新する。
function compose(
  previous: PreviewState,
  oldState: EditorState,
  transaction: Transaction
): PreviewState {
  if (previous.phase === 'disabled') return disabled

  const base = previous.phase === 'ready' ? previous : previous.base
  let { revealed, decorations } = previous

  if (previous.phase === 'ready' && oldState.selection.empty) {
    const atCaret = markdownSourceRangesAt(
      base.layout.replacements,
      oldState.selection.head
    )

    if (atCaret.length) {
      revealed = revealed.concat(atCaret)
      decorations = buildMarkdownDecorations(
        oldState,
        { ...base, revealed },
        base
      ).decorations
    }
  }

  return {
    phase: 'composing',
    base,
    revealed:
      inputLifecycleMetadata.get(transaction)?.focused === false
        ? []
        : mapMarkdownSource(revealed, transaction),
    decorations: decorations.map(transaction.mapping, transaction.doc)
  }
}

export const markdownPreviewState: StateField<PreviewState> = {
  init: () => disabled,

  apply(transaction, previous, oldState, newState) {
    const lifecycle = inputLifecycleKey.getState(newState)
    if (!lifecycle?.markdown) return disabled
    if (lifecycle.composing) return compose(previous, oldState, transaction)

    const options = markdownPreviewMetadata.get(transaction)
    const refresh = refreshMarkdown.get(transaction)
    const { focused } = lifecycle
    const blur = inputLifecycleMetadata.get(transaction)?.focused === false

    if (
      previous.phase === 'ready' &&
      !transaction.docChanged &&
      !transaction.selectionSet &&
      previous.focused === focused &&
      !blur &&
      !refresh &&
      !options
    ) {
      return previous
    }

    const layout =
      previous.phase === 'ready' && !transaction.docChanged && !refresh
        ? previous.layout
        : analyzeLayout(newState)

    const opened =
      previous.phase === 'ready'
        ? openedMarkdownSource(
            previous,
            documentToProjectedRange(oldState.doc, oldState.selection)
          )
        : previous.revealed

    const revealed = blur
      ? []
      : (options?.revealed ?? mapMarkdownSource(opened, transaction))
    const context = { focused, layout, revealed }
    const base = previous.phase === 'composing' ? previous.base : previous

    return {
      phase: 'ready',
      ...context,
      ...buildMarkdownDecorations(
        newState,
        context,
        !refresh && base.phase === 'ready' ? base : undefined,
        options?.failedWidgets
      )
    }
  }
}
