import type { Node } from '@tiptap/pm/model'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const segments = new WeakMap<Node, Intl.Segments>()

/** Immutable text nodes share their grapheme boundaries across caret moves. */
export function adjacentPosition(
  doc: Node,
  position: number,
  direction: -1 | 1
) {
  const { parent, parentOffset } = doc.resolve(position)
  const { node, offset } =
    direction > 0
      ? parent.childAfter(parentOffset)
      : parent.childBefore(parentOffset)
  if (!node) return undefined
  if (!node.isText) return position + direction * node.nodeSize

  const start = position - parentOffset + offset
  let boundaries = segments.get(node)

  if (!boundaries) {
    boundaries = graphemes.segment(node.text ?? '')
    segments.set(node, boundaries)
  }

  const segment = boundaries.containing(
    position - start + (direction < 0 ? -1 : 0)
  )
  if (!segment) return undefined

  return start + segment.index + (direction > 0 ? segment.segment.length : 0)
}
