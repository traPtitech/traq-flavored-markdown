import type { ProjectedRange } from '@traq-flavored-markdown/editor-core'

import type {
  MarkdownFormat,
  MarkdownLayout,
  RenderedFormat
} from './formats.js'
import type { MarkdownServices } from './services.js'

export type PreviewContext = {
  focused: boolean
  layout: MarkdownLayout
  revealed: readonly ProjectedRange[]
}

export type WidgetContent = ReturnType<MarkdownServices['render']>
export type FormatDisplay = 'source' | 'active' | WidgetContent
export type CaretAnchor = { offset: number; side: 1 | -1 }

export const containsRange = (outer: ProjectedRange, inner: ProjectedRange) =>
  outer.from <= inner.from && outer.to >= inner.to

export function markdownSourceActive(
  preview: PreviewContext,
  selection: ProjectedRange,
  format: MarkdownFormat
) {
  if (!preview.focused) return false
  if (selection.from < format.to && selection.to > format.from) return true

  return (
    containsRange(format, selection) &&
    preview.revealed.some(range => containsRange(range, format))
  )
}

export function caretAnchor(
  preview: PreviewContext,
  selection: ProjectedRange
): CaretAnchor | undefined {
  if (!preview.focused || selection.from !== selection.to) return

  const offset = selection.from
  let atEnd = false

  for (const format of preview.layout.replacements) {
    if (format.from > offset) break
    if (format.from === offset) return { offset, side: 1 }
    if (format.to === offset) atEnd = true
  }

  return atEnd ? { offset, side: -1 } : undefined
}

export function visibleWidgets(
  preview: PreviewContext,
  selection: ProjectedRange,
  resolve: (format: RenderedFormat) => WidgetContent | undefined
) {
  const widgets = new Map<RenderedFormat, WidgetContent>()
  let coveredUntil = -1

  for (const format of preview.layout.replacements) {
    if (
      format.from < coveredUntil ||
      markdownSourceActive(preview, selection, format)
    ) {
      continue
    }

    // 親の描画に失敗した場合は、その内側の置換も試す。
    const widget = resolve(format)
    if (!widget) continue

    widgets.set(format, widget)
    coveredUntil = format.to
  }

  return widgets
}

export function formatDisplay(
  format: MarkdownFormat,
  preview: PreviewContext,
  selection: ProjectedRange,
  widgets: ReadonlyMap<RenderedFormat, WidgetContent>
): FormatDisplay {
  if (format.kind === 'rendered') return widgets.get(format) ?? 'source'

  return format.kind === 'text-style' &&
    format.revealWhenActive &&
    markdownSourceActive(preview, selection, format)
    ? 'active'
    : 'source'
}

export function styledRanges(
  format: MarkdownFormat,
  syntax: MarkdownLayout['syntax']
) {
  if (format.kind === 'rendered' || format.content.from >= format.content.to) {
    return []
  }

  // 引用の色や水平線は全体に適用し、文字の装飾だけをガイドの範囲から外す。
  if (
    (format.kind === 'container' && format.container.quoteDepth > 0) ||
    format.kind === 'list-marker' ||
    format.kind === 'rule'
  ) {
    return [format.content]
  }

  return (format.contentRanges ?? [format.content]).flatMap(range =>
    markdownContentRanges(range, syntax)
  )
}

const markdownContentRanges = (
  content: ProjectedRange,
  syntax: readonly ProjectedRange[]
) => {
  const ranges: ProjectedRange[] = []
  let from = content.from

  let first = 0
  let last = syntax.length

  while (first < last) {
    const middle = (first + last) >>> 1

    if ((syntax[middle]?.to ?? Infinity) <= from) {
      first = middle + 1
    } else {
      last = middle
    }
  }

  for (let index = first; index < syntax.length; index++) {
    const guide = syntax[index]
    if (!guide) continue
    if (guide.to <= from) continue
    if (guide.from >= content.to) break

    if (from < guide.from) ranges.push({ from, to: guide.from })

    from = Math.max(from, guide.to)

    if (from >= content.to) break
  }

  if (from < content.to) ranges.push({ from, to: content.to })

  return ranges
}
