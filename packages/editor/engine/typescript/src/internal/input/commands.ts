import type { Editor } from '@tiptap/core'
import { Fragment } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'

import type {
  EditorContentValue,
  InputPart,
  ReferenceCodec
} from '../../types.js'
import { type DocumentRange, inputRange } from './coordinates.js'
import { partsToInlineContent } from './document.js'

/** Only references scanned from the document can retain their source spelling. */
function insertionParts<R>(
  value: EditorContentValue<R>,
  singleLine: boolean
): InputPart<R>[] {
  const parts: readonly InputPart<R>[] =
    typeof value === 'string'
      ? [{ type: 'text', text: value }]
      : 'type' in value
        ? [value]
        : value
  const result: InputPart<R>[] = []

  for (const part of parts) {
    if (part.type === 'reference') {
      result.push({ type: 'reference', reference: part.reference })
    } else if (part.type === 'text' && typeof part.text === 'string') {
      if (!part.text) continue
      const text = singleLine ? part.text.replace(/[\r\n]+/g, ' ') : part.text
      result.push({ type: 'text', text })
    } else {
      throw new TypeError('Expected a text or reference part')
    }
  }

  return result
}

export function replaceInput<R>(
  transaction: Transaction,
  { from, to }: DocumentRange,
  value: EditorContentValue<R>,
  codec: ReferenceCodec<R> | undefined,
  singleLine: boolean,
  origin: 'edit' | 'paste' | 'suggestion' = 'edit'
) {
  const parts = insertionParts(value, singleLine)
  if (!parts.length && (from === to || origin !== 'edit')) return false

  const { schema } = transaction.doc.type
  const nodes = partsToInlineContent(parts, codec)
  const fragment = Fragment.fromArray(
    nodes.map(node => schema.nodeFromJSON(node))
  )
  const selected = inputRange(transaction.doc, transaction.selection)
  const atSelection = selected.from === from && selected.to === to

  transaction.replaceWith(from, to, fragment)
  if (origin === 'paste') transaction.setMeta('uiEvent', 'paste')

  // Preserve a selection moved while the clipboard conversion was pending.
  if (origin !== 'paste' || atSelection) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, from + fragment.size)
    )
  }

  return true
}

export function createInputCommands<R>(options: {
  editor: () => Editor | undefined
  readonly: () => boolean
  singleLine: () => boolean
  codec: ReferenceCodec<R> | undefined
}) {
  function insert(
    parts: readonly InputPart<R>[],
    range: DocumentRange,
    origin: 'paste' | 'suggestion'
  ) {
    const editor = options.editor()
    if (!editor || editor.isDestroyed || options.readonly()) return

    const { tr } = editor.state
    if (
      replaceInput(
        tr,
        range,
        parts,
        options.codec,
        options.singleLine(),
        origin
      )
    ) {
      editor.view.dispatch(tr)
      if (origin === 'suggestion' && !editor.isDestroyed) editor.view.focus()
    }
  }

  return {
    insertParts: (parts: readonly InputPart<R>[], range: DocumentRange) =>
      insert(parts, range, 'suggestion'),
    pasteParts: (parts: readonly InputPart<R>[], range: DocumentRange) =>
      insert(parts, range, 'paste')
  }
}
