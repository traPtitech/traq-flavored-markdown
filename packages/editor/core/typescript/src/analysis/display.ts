import type { EditorDisplay, EditorMarker } from '../analysis.js'
import type { EditorRange } from '../coordinates.js'

export function displayRanges(
  range: EditorRange,
  content: readonly EditorRange[],
  markers: readonly EditorMarker[]
): EditorDisplay {
  const clip = (part: EditorRange) =>
    part.to <= range.to
      ? part
      : Object.freeze({ from: Math.min(part.from, range.to), to: range.to })

  const syntax = markers.flatMap(marker =>
    marker.kind === 'info' ? [] : marker.ranges.map(clip)
  )

  if (!content.length) {
    const opening = markers.find(marker => marker.kind === 'open')
    const empty = Math.min(range.to, opening?.ranges.at(-1)?.to ?? range.from)
    content = Object.freeze([Object.freeze({ from: empty, to: empty })])
  } else if (content.some(part => part.to > range.to)) {
    content = Object.freeze(content.map(clip))
  }

  return Object.freeze({ range, content, markers: Object.freeze(syntax) })
}
