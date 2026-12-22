import { closeHistory } from '@tiptap/pm/history'
import type { EditorState } from '@tiptap/pm/state'
import { planLineBreak } from '@traq-flavored-markdown/sdk/editor'

import type { MarkdownLineBreakOptions } from '../../types.js'
import {
  inputRange,
  projectedRange,
  toDocumentPosition
} from '../input/coordinates.js'
import { editorTextBetween } from '../input/text.js'
import { analyzeEditorProbe } from './analysis.js'
import { markdownListMetadata } from './listInput.js'
import { createMarkdownTransaction } from './operations.js'
import { requireMarkdownServices } from './services.js'

export type { MarkdownLineBreakOptions } from '../../types.js'

export const markdownLineBreak = (
  state: EditorState,
  options: MarkdownLineBreakOptions = {}
) => {
  const source = editorTextBetween(state.doc)

  const services = requireMarkdownServices(state)
  let plan

  try {
    plan = planLineBreak(source, projectedRange(state.doc, state.selection), {
      ...options,
      analyze: text => analyzeEditorProbe(state.doc, text, services.analyze)
    })
  } catch {
    // A continuation probe can exceed the parser limit even on a valid document.
    const { from, to } = inputRange(state.doc, state.selection)
    const newline = /\r\n|\r|\n/.exec(source)?.[0] ?? '\n'
    return closeHistory(state.tr).insertText(newline, from, to).scrollIntoView()
  }

  const transaction = createMarkdownTransaction(state, plan)

  if (plan.completion) {
    markdownListMetadata.set(transaction, {
      ...plan.completion,
      from: toDocumentPosition(plan.completion.from),
      to: toDocumentPosition(plan.completion.to)
    })
  }

  return transaction
}
