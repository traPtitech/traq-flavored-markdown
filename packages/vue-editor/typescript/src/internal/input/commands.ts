import type { Editor } from '@tiptap/core'

import type { InputPart, ReferenceCodec } from '../../types.js'
import { type DocumentRange, inputRange } from './coordinates.js'
import { partsToInlineContent } from './document.js'

export function createInputCommands<R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  codec: ReferenceCodec<R> | undefined
}) {
  const insertParts = (
    parts: readonly InputPart<R>[],
    range?: DocumentRange,
    focus = true,
    updateSelection = true
  ) => {
    const editor = options.editor()
    if (!editor || editor.isDestroyed || options.readonly()) return

    const normalized = parts.map(part =>
      part.type === 'text' && options.singleLine()
        ? { ...part, text: part.text.replace(/[\r\n]+/g, ' ') }
        : part
    )

    const chain = editor.chain()
    if (focus) chain.focus()

    chain
      .insertContentAt(
        range ?? inputRange(editor.state.doc, editor.state.selection),
        partsToInlineContent(normalized, options.codec),
        {
          updateSelection,
          parseOptions: { preserveWhitespace: 'full' }
        }
      )
      .run()
  }

  return {
    insertParts,
    pasteParts: (parts: readonly InputPart<R>[], range: DocumentRange) =>
      insertParts(parts, range, false, false),
    insertText: (text: string, range?: DocumentRange, focus?: boolean) =>
      insertParts([{ type: 'text', text }], range, focus)
  }
}
