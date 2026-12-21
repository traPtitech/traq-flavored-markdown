import type { EditorState } from '@tiptap/pm/state'
import { planLineBreak } from '@traq-flavored-markdown/sdk/editor'

import type { MarkdownLineBreakOptions } from '../../types.js'
import { projectedRange, toDocumentPosition } from '../input/coordinates.js'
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

  const plan = planLineBreak(
    source,
    projectedRange(state.doc, state.selection),
    {
      ...options,

      analyze: source =>
        analyzeEditorProbe(
          state.doc,
          source,
          requireMarkdownServices(state).analyze
        )
    }
  )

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
