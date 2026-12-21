import type { Editor } from '@tiptap/core'

import type { InputPart } from '../../types.js'
import { type DocumentRange, inputRange } from './coordinates.js'
import { partsToInlineContent } from './document.js'

export function createInputCommands<R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  acceptsReferences: boolean
}) {
  const insertParts = (
    parts: readonly InputPart<R>[],
    range?: DocumentRange,
    focus = true
  ) => {
    const editor = options.editor()
    if (!editor || editor.isDestroyed || options.readonly()) return

    const normalized = parts.map(part =>
      part.type === 'text' && options.singleLine()
        ? { ...part, text: part.text.replace(/[\r\n]+/g, ' ') }
        : part
    )

    if (
      !options.acceptsReferences &&
      normalized.some(part => part.type === 'reference')
    ) {
      throw new TypeError('Missing reference codec')
    }

    const chain = editor.chain()
    if (focus) chain.focus()

    chain
      .insertContentAt(
        range ?? inputRange(editor.state.doc, editor.state.selection),
        partsToInlineContent(normalized),
        {
          parseOptions: { preserveWhitespace: 'full' }
        }
      )
      .run()
  }

  return {
    insertParts,
    insertText: (text: string, range?: DocumentRange, focus?: boolean) =>
      insertParts([{ type: 'text', text }], range, focus)
  }
}
