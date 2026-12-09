import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

import { transactionMetadata } from './metadata.js'

const key = new PluginKey<DecorationSet>('verticalCaret')
const separatorClass = 'reference-input-vertical-caret'

export const verticalCaretMetadata = transactionMetadata<number>(key)

export const restoreVerticalCaret = (view: EditorView) => {
  const separator = view.dom.querySelector(`.${separatorClass}`)
  const parent = separator?.parentNode
  const native = view.dom.ownerDocument.getSelection()
  if (!separator || !parent || !native?.isCollapsed || !view.hasFocus()) {
    return false
  }

  const offset = Array.from(parent.childNodes).indexOf(separator) + 1
  if (native.focusNode !== parent || native.focusOffset !== offset) {
    native.collapse(parent, offset)
  }

  return true
}

export const verticalCaretPlugin = () =>
  new Plugin({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (transaction, previous) => {
        const caret = verticalCaretMetadata.get(transaction)
        if (caret) {
          return DecorationSet.create(transaction.doc, [
            Decoration.widget(
              caret,
              view => {
                // 改行直後の参照の手前にも、ネイティブカーソルを描画できる境界を作る。
                const separator = view.dom.ownerDocument.createElement('img')
                separator.className = separatorClass
                separator.alt = ''
                separator.setAttribute('aria-hidden', 'true')
                return separator
              },
              { side: 1, raw: true, relaxedSide: true }
            )
          ])
        }

        return transaction.selectionSet || transaction.docChanged
          ? DecorationSet.empty
          : previous
      }
    },
    props: { decorations: state => key.getState(state) },
    view: () => ({
      update: view => {
        restoreVerticalCaret(view)
      }
    })
  })
