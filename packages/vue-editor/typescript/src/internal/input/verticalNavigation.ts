import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { type Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import { currentInputSelection } from './selection.js'
import { verticalCaretMetadata } from './verticalCaret.js'

type Direction = -1 | 1
type RowBounds = { top: number; bottom: number }
type Caret = RowBounds & { pos: number; side: Direction; x: number }

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const modifierKeys = new Set(['Shift', 'Control', 'Alt', 'Meta'])

const middle = ({ top, bottom }: RowBounds) => (top + bottom) / 2

const sameRow = (first: RowBounds, second: RowBounds) =>
  Math.abs(middle(first) - middle(second)) <=
  Math.min(first.bottom - first.top, second.bottom - second.top) / 2

const createCaretReader = (view: EditorView) => {
  const doc = view.state.doc
  const segments = new WeakMap<ProseMirrorNode, Intl.Segments>()

  const caretsAt = (pos: number): Caret[] => {
    const { nodeBefore, nodeAfter } = doc.resolve(pos)
    const afterBreak = nodeBefore?.text?.endsWith('\n')
    const beforeBreak = nodeAfter?.text?.startsWith('\n')
    const read = (side: Direction) => {
      const adjacent = side < 0 ? nodeBefore : nodeAfter
      if (adjacent?.type.name === 'reference') {
        const element = view.nodeDOM(side < 0 ? pos - adjacent.nodeSize : pos)
        if (element instanceof Element) {
          const rects = element.getClientRects()
          const rect = side < 0 ? rects[rects.length - 1] : rects[0]
          if (rect) {
            const rtl = getComputedStyle(element).direction === 'rtl'
            const x = side < 0 !== rtl ? rect.right : rect.left
            return { pos, side, x, top: rect.top, bottom: rect.bottom }
          }
        }
      }

      const { left: x, top, bottom } = view.coordsAtPos(pos, side)
      return { pos, side, x, top, bottom }
    }

    // 改行には前後それぞれに文書位置があり、折り返しでは一つの文書位置を共有する。
    if (afterBreak) return [read(1)]
    if (beforeBreak) return [read(-1)]

    const before = read(-1)
    const after = read(1)
    return before.x === after.x && sameRow(before, after)
      ? [after]
      : [before, after]
  }

  const step = (pos: number, direction: Direction) => {
    const { parent, parentOffset } = doc.resolve(pos)
    const { node, offset } =
      direction > 0
        ? parent.childAfter(parentOffset)
        : parent.childBefore(parentOffset)
    if (!node) return undefined
    if (!node.isText) return pos + direction * node.nodeSize

    const start = pos - parentOffset + offset
    let boundaries = segments.get(node)
    if (!boundaries) {
      boundaries = graphemes.segment(node.text ?? '')
      segments.set(node, boundaries)
    }

    const segment = boundaries.containing(
      pos - start + (direction < 0 ? -1 : 0)
    )
    if (!segment) return undefined
    return start + segment.index + (direction > 0 ? segment.segment.length : 0)
  }

  return { caretsAt, step }
}

const originCaret = (view: EditorView, carets: Caret[]) => {
  const selection = view.dom.ownerDocument.getSelection()
  const focus = selection?.focusNode
  if (carets.length === 1 || !focus || !view.dom.contains(focus)) {
    return carets[0]
  }

  const range = view.dom.ownerDocument.createRange()
  range.setStart(focus, selection.focusOffset)
  const rect = range.getClientRects()[0]
  if (!rect) return carets[carets.length - 1]

  return (
    carets.find(
      caret => sameRow(caret, rect) && Math.abs(caret.x - rect.left) < 1
    ) ?? carets[carets.length - 1]
  )
}

const destinationCaret = (
  reader: ReturnType<typeof createCaretReader>,
  origin: Caret,
  x: number,
  direction: Direction
) => {
  let destination: Caret | undefined
  let pos: number | undefined = origin.pos

  while (pos !== undefined) {
    const carets = reader.caretsAt(pos)
    if (direction < 0) carets.reverse()

    for (const caret of carets) {
      if (
        caret.top >= caret.bottom ||
        sameRow(origin, caret) ||
        (middle(caret) - middle(origin)) * direction <= 0
      ) {
        continue
      }

      if (destination && !sameRow(destination, caret)) return destination
      if (!destination || Math.abs(caret.x - x) < Math.abs(destination.x - x)) {
        destination = caret
      }
    }

    pos = reader.step(pos, direction)
  }

  return destination
}

export const createVerticalNavigation = () => {
  let previous:
    | {
        doc: ProseMirrorNode
        selection: Selection
        side: Direction
        x: number | undefined
      }
    | undefined

  const reset = () => {
    previous = undefined
  }

  const move = (view: EditorView, event: KeyboardEvent) => {
    const direction =
      event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : undefined
    if (direction === undefined) {
      if (previous && !modifierKeys.has(event.key)) previous.x = undefined
      return false
    }

    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !view.editable ||
      !view.dom.querySelector('.reference-token') ||
      !view.dom.getClientRects().length
    ) {
      reset()
      return false
    }

    const { doc } = view.state
    const selection = currentInputSelection(view)
    const paragraph = doc.firstChild
    if (
      !paragraph ||
      selection.$head.parent !== paragraph ||
      selection.$anchor.parent !== paragraph
    ) {
      reset()
      return false
    }

    const saved =
      previous?.doc === doc && previous.selection.eq(selection)
        ? previous
        : undefined
    const reader = createCaretReader(view)
    const carets = reader.caretsAt(selection.head)
    const origin =
      (saved?.x !== undefined &&
        carets.find(caret => caret.side === saved.side)) ||
      originCaret(view, carets)

    if (!origin) {
      reset()
      return false
    }

    const left = view.dom.getBoundingClientRect().left
    const x = saved?.x ?? origin.x - left
    const target = destinationCaret(reader, origin, x + left, direction)
    const head = target?.pos ?? (direction < 0 ? 1 : paragraph.content.size + 1)
    const next = TextSelection.create(
      doc,
      event.shiftKey ? selection.anchor : head,
      head
    )

    previous = { doc, selection: next, side: target?.side ?? direction, x }
    const transaction = view.state.tr.setSelection(next).scrollIntoView()
    if (
      next.empty &&
      next.$head.nodeBefore?.text?.endsWith('\n') &&
      next.$head.nodeAfter?.type.name === 'reference'
    ) {
      verticalCaretMetadata.set(transaction, head)
    }

    view.dispatch(transaction)
    return true
  }

  const insertText = (view: EditorView, event: InputEvent) => {
    const { doc, selection } = view.state
    if (
      event.inputType !== 'insertText' ||
      event.data === null ||
      previous?.doc !== doc ||
      previous.selection !== selection ||
      !currentInputSelection(view).eq(selection)
    ) {
      return false
    }

    const target = event.getTargetRanges?.()[0]
    if (
      !target ||
      !view.dom.contains(target.startContainer) ||
      !view.dom.contains(target.endContainer)
    ) {
      return false
    }

    const from = view.posAtDOM(target.startContainer, target.startOffset)
    const to = view.posAtDOM(target.endContainer, target.endOffset)
    if (from === selection.from && to === selection.to) return false

    // ネイティブ入力が参照前の改行をまたいで挿入点を丸めても、移動先に入力する。
    reset()
    view.dispatch(view.state.tr.insertText(event.data).scrollIntoView())
    event.preventDefault()
    return true
  }

  return { insertText, move, reset }
}
