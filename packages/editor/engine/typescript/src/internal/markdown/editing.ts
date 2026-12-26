import {
  type EditorState,
  TextSelection,
  type Transaction
} from '@tiptap/pm/state'

import type { ProjectedRange } from '../../types.js'
import {
  toDocumentPosition,
  toDocumentRange,
  toEditorOffset
} from '../input/coordinates.js'
import { adjacentPosition } from '../input/graphemes.js'
import type { MarkdownFormat } from './formats.js'

export type MarkdownEditingState = {
  enabled: boolean
  focused: boolean
  composing: boolean
  formats: readonly MarkdownFormat[]
  widgets: readonly Extract<MarkdownFormat, { kind: 'rendered-inline' }>[]
  revealed: ProjectedRange[]
}

type SourceEdit = { transaction: Transaction; revealed?: ProjectedRange[] }
type Direction = 'backward' | 'forward'

const containsRange = (first: ProjectedRange, second: ProjectedRange) =>
  first.from <= second.from && first.to >= second.to

export const markdownSourceActive = (
  preview: MarkdownEditingState,
  selection: EditorState['selection'],
  format: MarkdownFormat
) =>
  preview.focused &&
  ((selection.empty
    ? selection.from > toDocumentPosition(format.from) &&
      selection.to < toDocumentPosition(format.to)
    : selection.from < toDocumentPosition(format.to) &&
      selection.to > toDocumentPosition(format.from)) ||
    (selection.from >= toDocumentPosition(format.from) &&
      selection.to <= toDocumentPosition(format.to) &&
      preview.revealed.some(range => containsRange(range, format))))

export const markdownSourceRangesAt = (
  formats: readonly MarkdownFormat[],
  position: number
) =>
  formats
    .filter(
      format =>
        format.kind === 'rendered-inline' &&
        position >= toDocumentPosition(format.from) &&
        position <= toDocumentPosition(format.to)
    )
    .map(({ from, to }) => ({ from, to }))

export const retainMarkdownSource = (
  previous: MarkdownEditingState,
  oldState: EditorState,
  transaction: Transaction
): ProjectedRange[] => {
  // 原文を置換して表示する装飾だけを保持し、親の引用や表から別のセルまで開かない。
  const opened = previous.revealed.concat(
    previous.formats.filter(
      format =>
        format.kind === 'rendered-inline' &&
        markdownSourceActive(previous, oldState.selection, format)
    )
  )

  const retained: ProjectedRange[] = []

  for (const range of opened) {
    const documentRange = toDocumentRange(range)
    const from = transaction.mapping.mapResult(documentRange.from, 1)
    const to = transaction.mapping.mapResult(documentRange.to, -1)

    if (
      from.deletedAcross ||
      to.deletedAcross ||
      (from.deleted && to.deleted)
    ) {
      continue
    }

    const mapped = {
      ...range,
      from: toEditorOffset(from.pos),
      to: toEditorOffset(to.pos)
    }

    if (
      transaction.selection.from < from.pos ||
      transaction.selection.to > to.pos ||
      retained.some(range => containsRange(range, mapped))
    ) {
      continue
    }

    retained.push(mapped)
  }

  return retained
}

/** 非表示の記号を飛ばさず、原文の先頭・末尾へ入り直す。 */
export const enterMarkdownSource = (
  state: EditorState,
  preview: MarkdownEditingState,
  direction: Direction,
  extend: boolean
): SourceEdit | undefined => {
  if (
    !(state.selection instanceof TextSelection) ||
    (!state.selection.empty && !extend)
  ) {
    return
  }

  const head = state.selection.head
  if (!preview.widgets.length) return

  const adjacent =
    adjacentPosition(state.doc, head, direction === 'backward' ? -1 : 1) ?? head

  const edge = (format: MarkdownFormat) =>
    direction === 'backward'
      ? toDocumentPosition(format.to)
      : toDocumentPosition(format.from)

  const format = preview.widgets.find(
    format => edge(format) === head || edge(format) === adjacent
  )
  if (!format) return

  const position = extend ? adjacent : edge(format)

  const reveal =
    extend ||
    format.editing?.revealOnArrow !== 'from-boundary' ||
    head === position

  return {
    transaction: state.tr
      .setSelection(
        TextSelection.create(
          state.doc,
          extend ? state.selection.anchor : position,
          position
        )
      )
      .scrollIntoView(),

    ...(reveal
      ? { revealed: markdownSourceRangesAt(preview.formats, position) }
      : {})
  }
}

/** DOM の可視範囲ではなく、原文上の選択範囲を削除する。 */
export const deleteMarkdownSource = (
  state: EditorState,
  preview: MarkdownEditingState,
  direction: Direction
): SourceEdit | undefined => {
  const { selection } = state
  if (!(selection instanceof TextSelection)) return

  const transaction = state.tr

  if (!selection.empty) {
    return { transaction: transaction.deleteSelection().scrollIntoView() }
  }

  const position = selection.head

  const edge = (format: MarkdownFormat) =>
    direction === 'backward'
      ? toDocumentPosition(format.to)
      : toDocumentPosition(format.from)

  const boundary = preview.widgets.find(format => edge(format) === position)

  if (
    boundary &&
    (direction === 'forward' ||
      boundary.editing?.deleteBackward !== 'delete-grapheme')
  ) {
    return {
      transaction: transaction.scrollIntoView(),
      revealed: markdownSourceRangesAt(preview.formats, position)
    }
  }

  const resolved = state.doc.resolve(position)

  const node =
    direction === 'backward' ? resolved.nodeBefore : resolved.nodeAfter

  if (!node?.isText) {
    // メンションの再編集などは既存の参照ノードの操作へ引き継ぐ。
    return
  }

  const adjacent = adjacentPosition(
    state.doc,
    position,
    direction === 'backward' ? -1 : 1
  )
  if (adjacent === undefined) return

  const from = Math.min(position, adjacent)
  const to = Math.max(position, adjacent)
  transaction.delete(from, to)
  transaction.setSelection(TextSelection.create(transaction.doc, from))

  return { transaction: transaction.scrollIntoView() }
}
