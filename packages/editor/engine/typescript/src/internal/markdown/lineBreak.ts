import { closeHistory } from '@tiptap/pm/history'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { planLineBreak } from '@traq-flavored-markdown/editor-core'

import type { MarkdownLineBreakOptions } from '../../types.js'
import {
  clampDocumentRange,
  documentToProjectedRange,
  toDocumentPosition
} from '../input/coordinates.js'
import { documentProjection } from '../input/document.js'
import { analyzeEditorProbe, currentAnalysisFailure } from './analysis.js'
import { markdownListMetadata } from './listInput.js'
import { applyMarkdownPlan } from './operations.js'
import { requireMarkdownServices } from './services.js'

export type { MarkdownLineBreakOptions } from '../../types.js'

function isResourceLimit(cause: unknown) {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    cause.code === 'resource_limit'
  )
}

export const markdownLineBreak = (
  state: EditorState,
  options: MarkdownLineBreakOptions = {}
) => {
  return applyMarkdownLineBreak(state, closeHistory(state.tr), options)
}

export function applyMarkdownLineBreak(
  state: EditorState,
  transaction: Transaction,
  options: MarkdownLineBreakOptions = {}
) {
  const { doc, selection } = transaction
  const source = documentProjection(doc).projectedText
  const services = requireMarkdownServices(state)
  let plan
  let probing = false

  try {
    plan = planLineBreak(source, documentToProjectedRange(doc, selection), {
      ...options,
      analyze(text) {
        probing = text !== source
        return analyzeEditorProbe(doc, text, services.analyze)
      }
    })
  } catch (cause) {
    // The full document has its own cached failure and notification. Only
    // a continuation probe can exceed the limit on an otherwise valid draft.
    const reported =
      doc === state.doc && currentAnalysisFailure(doc, services.analyze)
    if (!reported && !(probing && isResourceLimit(cause))) {
      services.reportError?.(cause, 'lineBreak')
    }

    const { from, to } = clampDocumentRange(doc, selection)
    const newline = /\r\n|\r|\n/.exec(source)?.[0] ?? '\n'
    return transaction.insertText(newline, from, to).scrollIntoView()
  }

  applyMarkdownPlan(transaction, plan)

  if (plan.completion) {
    markdownListMetadata.set(transaction, {
      ...plan.completion,
      from: toDocumentPosition(plan.completion.from),
      to: toDocumentPosition(plan.completion.to)
    })
  }

  return transaction
}
