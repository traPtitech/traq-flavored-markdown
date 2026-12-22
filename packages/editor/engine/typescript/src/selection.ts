import type { EditorSelection } from './types.js'

function range(anchor: number, head: number): EditorSelection {
  if (
    !Number.isSafeInteger(anchor) ||
    !Number.isSafeInteger(head) ||
    anchor < 0 ||
    head < 0
  ) {
    throw new RangeError('Expected non-negative selection offsets')
  }

  return Object.freeze({
    anchor,
    head,
    from: Math.min(anchor, head),
    to: Math.max(anchor, head)
  })
}

export const selection = Object.freeze({
  cursor: (position: number) => range(position, position),
  range
})
