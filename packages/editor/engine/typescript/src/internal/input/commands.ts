import { Fragment } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type {
  InsertionPart,
  ReferenceCodec
} from '@traq-flavored-markdown/editor-core'

import type { EditorContentValue } from '../../commands.js'
import { type DocumentRange, clampDocumentRange } from './coordinates.js'
import { partsToInlineContent } from './document.js'
import { asSingleLine } from './singleLine.js'

/** An empty paste or completion must preserve the text it would replace. */
export function hasInsertion<R>(parts: readonly InsertionPart<R>[]) {
  return parts.some(part => part.type === 'reference' || part.text)
}

/** Only references scanned from the document can retain their source spelling. */
function insertionParts<R>(
  value: EditorContentValue<R>,
  singleLine: boolean
): InsertionPart<R>[] {
  const parts: readonly InsertionPart<R>[] =
    typeof value === 'string'
      ? [{ type: 'text', text: value }]
      : 'type' in value
        ? [value]
        : value
  const result: InsertionPart<R>[] = []

  let text = ''

  function flushText() {
    if (!text) return

    result.push({ type: 'text', text: singleLine ? asSingleLine(text) : text })
    text = ''
  }

  for (const part of parts) {
    if (part.type === 'reference') {
      flushText()
      result.push({ type: 'reference', reference: part.reference })
    } else if (part.type === 'text' && typeof part.text === 'string') {
      text += part.text
    } else {
      throw new TypeError('Expected a text or reference part')
    }
  }

  flushText()
  return result
}

export function replaceInput<R>(
  transaction: Transaction,
  { from, to }: DocumentRange,
  value: EditorContentValue<R>,
  codec: ReferenceCodec<R> | undefined,
  singleLine: boolean,
  origin: 'edit' | 'paste' = 'edit'
) {
  const parts = insertionParts(value, singleLine)
  if (!parts.length && (from === to || origin !== 'edit')) return false

  const { schema } = transaction.doc.type
  const nodes = partsToInlineContent(parts, codec)
  const fragment = Fragment.fromArray(
    nodes.map(node => schema.nodeFromJSON(node))
  )
  const selected = clampDocumentRange(transaction.doc, transaction.selection)
  const atSelection = selected.from === from && selected.to === to

  transaction.replaceWith(from, to, fragment)

  // Preserve a selection moved while the clipboard conversion was pending.
  if (origin !== 'paste' || atSelection) {
    transaction.setSelection(
      TextSelection.create(transaction.doc, from + fragment.size)
    )
  }

  return true
}
