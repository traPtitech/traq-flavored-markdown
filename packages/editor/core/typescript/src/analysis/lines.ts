import type { EditorContainer, EditorLine } from '../analysis.js'

export type MutableLine = {
  from: number
  to: number
  contentFrom: number
  containers: EditorContainer[]
  quoteDepth: number
  indent: number
  literal: boolean
}

export function indexLines(text: string): MutableLine[] {
  const lines: MutableLine[] = []
  let from = 0

  function append(to: number) {
    lines.push({
      from,
      to,
      contentFrom: from,
      containers: [],
      quoteDepth: 0,
      indent: 0,
      literal: false
    })
  }

  for (const match of text.matchAll(/\r\n|\r|\n/g)) {
    append(match.index)
    from = match.index + match[0].length
  }

  append(text.length)
  return lines
}

export function lineIndexAt(
  lines: readonly Pick<EditorLine, 'from'>[],
  position: number
) {
  let lo = 0
  let hi = lines.length

  while (lo + 1 < hi) {
    const middle = (lo + hi) >>> 1

    const line = lines[middle]
    if (!line) throw new Error('Invalid editor line index')

    if (line.from <= position) {
      lo = middle
    } else {
      hi = middle
    }
  }

  return lo
}

export function lineStartingAt(lines: readonly EditorLine[], start: number) {
  const line = lines[lineIndexAt(lines, start)]
  return line?.from === start ? line : undefined
}
