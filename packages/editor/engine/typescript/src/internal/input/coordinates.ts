import type { Node } from '@tiptap/pm/model'
import { assertEditorRange } from '@traq-flavored-markdown/editor-core'

import type { EditorRange, ProjectedRange } from '../../types.js'

declare const documentPosition: unique symbol
export type DocumentPosition = number & { readonly [documentPosition]: true }

export type DocumentRange = Readonly<{
  from: DocumentPosition
  to: DocumentPosition
}>

export const toDocumentPosition = (offset: number): DocumentPosition =>
  (offset + 1) as DocumentPosition

export const toEditorOffset = (position: number) => position - 1

export const documentRange = (range: EditorRange): DocumentRange => {
  if (
    !Number.isSafeInteger(range.from) ||
    !Number.isSafeInteger(range.to) ||
    range.from < 1 ||
    range.to < range.from
  ) {
    throw new RangeError('Invalid input document range')
  }

  return {
    from: range.from as DocumentPosition,
    to: range.to as DocumentPosition
  }
}

export const toDocumentRange = (range: ProjectedRange): DocumentRange =>
  documentRange({
    from: toDocumentPosition(range.from),
    to: toDocumentPosition(range.to)
  })

/** AllSelection includes the paragraph delimiters, which are outside the editable text. */
export const inputRange = (doc: Node, range: EditorRange): DocumentRange => {
  const end = doc.content.size - 1
  const clamp = (position: number) => Math.min(end, Math.max(1, position))

  return documentRange({ from: clamp(range.from), to: clamp(range.to) })
}

export const projectedRange = (
  doc: Node,
  range: EditorRange
): ProjectedRange => {
  const { from, to } = inputRange(doc, range)
  return Object.freeze({ from: toEditorOffset(from), to: toEditorOffset(to) })
}

export const checkedDocumentRange = (text: string, range: ProjectedRange) => {
  assertEditorRange(text, range)
  return toDocumentRange(range)
}
