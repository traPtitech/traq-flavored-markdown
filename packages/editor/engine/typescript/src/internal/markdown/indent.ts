import type { EditorState } from '@tiptap/pm/state'
import { planIndent } from '@traq-flavored-markdown/editor-core'

import { projectedRange } from '../input/coordinates.js'
import { editorTextBetween } from '../input/text.js'
import { createMarkdownTransaction } from './operations.js'

export const markdownIndent = (
  state: EditorState,
  direction: 'indent' | 'outdent' = 'indent'
) => {
  const source = editorTextBetween(state.doc)

  const plan = planIndent(source, projectedRange(state.doc, state.selection), {
    direction
  })

  return createMarkdownTransaction(
    state,
    plan,
    !(state.selection.empty && direction === 'indent')
  )
}
