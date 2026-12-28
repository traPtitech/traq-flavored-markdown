import type { EditorState } from '@tiptap/pm/state'
import { planIndent } from '@traq-flavored-markdown/editor-core'

import { documentToProjectedRange } from '../input/coordinates.js'
import { documentProjection } from '../input/document.js'
import { createMarkdownTransaction } from './operations.js'

export const markdownIndent = (
  state: EditorState,
  direction: 'indent' | 'outdent' = 'indent'
) => {
  const source = documentProjection(state.doc).projectedText

  const plan = planIndent(
    source,
    documentToProjectedRange(state.doc, state.selection),
    {
      direction
    }
  )

  return createMarkdownTransaction(
    state,
    plan,
    !(state.selection.empty && direction === 'indent')
  )
}
