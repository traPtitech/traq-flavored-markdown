import { closeHistory } from '@tiptap/pm/history'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { planLineBreak } from '@traq-flavored-markdown/editor-core'

import type { MarkdownLineBreakOptions } from '../../types.js'
import {
  inputRange,
  projectedRange,
  toDocumentPosition
} from '../input/coordinates.js'
import { editorTextBetween } from '../input/text.js'
import { analyzeEditorProbe } from './analysis.js'
import { markdownListMetadata } from './listInput.js'
import { applyMarkdownPlan } from './operations.js'
import { requireMarkdownServices } from './services.js'

export type { MarkdownLineBreakOptions } from '../../types.js'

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
  const source = editorTextBetween(doc)
  const services = requireMarkdownServices(state)
  let plan

  try {
    plan = planLineBreak(source, projectedRange(doc, selection), {
      ...options,
      analyze: text => analyzeEditorProbe(doc, text, services.analyze)
    })
  } catch {
    // A continuation probe can exceed the parser limit even on a valid document.
    const { from, to } = inputRange(doc, selection)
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
