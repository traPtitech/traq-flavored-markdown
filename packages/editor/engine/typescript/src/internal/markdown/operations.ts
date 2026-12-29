import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { EditPlan } from '@traq-flavored-markdown/editor-core'

import { toDocumentPosition } from '../input/coordinates.js'

export function applyMarkdownPlan(
  transaction: Transaction,
  plan: EditPlan,
  preserveSelection = false
) {
  const selection = transaction.selection
  const step = transaction.steps.length

  for (const change of [...plan.changes].reverse()) {
    transaction.insertText(
      change.text,
      toDocumentPosition(change.from),
      toDocumentPosition(change.to)
    )
  }

  transaction.setSelection(
    preserveSelection
      ? selection.map(transaction.doc, transaction.mapping.slice(step))
      : TextSelection.create(
          transaction.doc,
          toDocumentPosition(plan.selection.from),
          toDocumentPosition(plan.selection.to)
        )
  )

  return transaction.scrollIntoView()
}
