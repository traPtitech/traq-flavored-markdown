import type { EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

import { toDocumentPosition } from '../input/coordinates.js'
import { markdownSourceActive } from './editing.js'
import { type MarkdownFormat, isMarkdownSourceOnly } from './formats.js'
import type { PreviewDecorations, WidgetContent } from './previewState.js'
import { requireMarkdownServices } from './services.js'
import { markdownWidget } from './widget.js'

export const buildMarkdownDecorations = (
  state: EditorState,
  preview: PreviewDecorations,
  previous?: PreviewDecorations
): Pick<
  PreviewDecorations,
  'decorations' | 'decorationCache' | 'anchor' | 'widgets' | 'failedWidgets'
> => {
  if (!preview.enabled) {
    return {
      decorations: DecorationSet.empty,
      failedWidgets: new Set(),
      decorationCache: new Map(),
      widgets: [],
      anchor: undefined
    }
  }

  const reusable = previous?.enabled && previous.formats === preview.formats

  let result = reusable ? previous.decorations : DecorationSet.empty
  const added: Decoration[] = []
  const removed: Decoration[] = []
  const decorationCache: PreviewDecorations['decorationCache'] = new Map()
  const syntax = preview.syntax
  const previousAnchor = reusable ? previous.anchor : undefined
  let anchor: PreviewDecorations['anchor']

  const replacements = preview.formats
    .filter(format => format.kind === 'rendered')
    .sort((a, b) => a.from - b.from || b.to - a.to)

  // A closed outer preview already renders its entire subtree.
  const widgets = new Map<(typeof replacements)[number], WidgetContent>()
  const failedWidgets = new Set(reusable ? preview.failedWidgets : [])
  const services = requireMarkdownServices(state)
  let coveredUntil = -1

  for (const format of replacements) {
    if (
      format.from < coveredUntil ||
      failedWidgets.has(format) ||
      markdownSourceActive(preview, state.selection, format)
    ) {
      continue
    }

    const cached = reusable ? previous.decorationCache.get(format) : undefined

    try {
      const { document, node } = format.replacement
      widgets.set(format, cached?.widget ?? services.render(document, node))
    } catch (error) {
      failedWidgets.add(format)
      services.reportError?.(error)
      continue
    }

    coveredUntil = format.to
  }

  const caretAtBoundary =
    preview.focused &&
    state.selection.empty &&
    replacements.some(
      format =>
        state.selection.head === toDocumentPosition(format.from) ||
        state.selection.head === toDocumentPosition(format.to)
    )

  if (caretAtBoundary) {
    const side = replacements.some(
      format => state.selection.head === toDocumentPosition(format.from)
    )
      ? 1
      : -1

    if (
      previousAnchor?.position === state.selection.head &&
      previousAnchor.side === side
    ) {
      anchor = previousAnchor
    } else {
      const decoration = Decoration.widget(
        state.selection.head,
        () => {
          const span = document.createElement('span')
          span.className = 'markdown-input-caret-anchor'
          span.setAttribute('aria-hidden', 'true')
          span.textContent = '\u200B'
          return span
        },
        { key: `markdown-input-caret-anchor:${side}`, side }
      )

      anchor = { position: state.selection.head, side, decoration }
      added.push(decoration)
    }
  }

  if (previousAnchor && anchor !== previousAnchor) {
    removed.push(previousAnchor.decoration)
  }

  for (const format of preview.formats) {
    const active =
      format.kind === 'text-style' &&
      format.revealWhenActive === true &&
      markdownSourceActive(preview, state.selection, format)

    const widget = format.kind === 'rendered' ? widgets.get(format) : undefined
    const sourceVisible = widget === undefined

    const cached = reusable ? previous.decorationCache.get(format) : undefined

    if (
      cached &&
      cached.visible === sourceVisible &&
      cached.active === active
    ) {
      decorationCache.set(format, cached)
      continue
    }

    if (cached) removed.push(...cached.decorations)

    const decorations: Decoration[] = []
    decorationCache.set(format, {
      visible: sourceVisible,
      active,
      decorations,
      widget
    })
    const className = `markdown-input-${format.classSuffix}`

    if (
      format.container &&
      (format.container.quoteDepth || format.container.indent)
    ) {
      const { quoteDepth, indent } = format.container

      decorations.push(
        Decoration.widget(
          toDocumentPosition(format.from),
          () => {
            const guide = document.createElement('span')
            guide.className = 'markdown-input-container-guide'
            guide.setAttribute('aria-hidden', 'true')
            guide.style.paddingInlineEnd = `${indent}ch`

            for (let depth = 0; depth < quoteDepth; depth++) {
              const bar = document.createElement('span')
              bar.className = 'markdown-input-quote-bar'
              guide.append(bar)
            }

            return guide
          },
          {
            key: `markdown-input-container:${format.from}:${quoteDepth}:${indent}`,
            side: -1
          }
        )
      )
    }

    if (isMarkdownSourceOnly(format)) {
      decorations.push(
        Decoration.inline(
          toDocumentPosition(format.from),
          toDocumentPosition(format.to),
          {
            class: 'markdown-input-source'
          }
        )
      )

      added.push(...decorations)
      continue
    }

    if (format.content.from < format.content.to && format.kind !== 'rendered') {
      // 引用の色や水平線は全体に適用し、文字の装飾だけをガイドの範囲から外す。
      const ranges =
        (format.kind === 'container' && format.container.quoteDepth > 0) ||
        format.kind === 'list-marker' ||
        format.kind === 'rule'
          ? [format.content]
          : (format.contentRanges ?? [format.content]).flatMap(range =>
              markdownContentRanges(range, syntax)
            )

      for (const range of ranges) {
        decorations.push(
          Decoration.inline(
            toDocumentPosition(range.from),
            toDocumentPosition(range.to),
            {
              class: className + (active ? ' markdown-input-active' : '')
            }
          )
        )
      }
    }

    // A block covers its whole subtree while mounted. Its delimiters alone
    // are syntax guides when the user moves inside it.
    const guides = widget ? [format.content] : format.syntax

    for (const syntax of guides) {
      if (sourceVisible && format.kind === 'rendered' && !format.block) {
        continue
      }

      if (syntax.from < syntax.to) {
        decorations.push(
          Decoration.inline(
            toDocumentPosition(syntax.from),
            toDocumentPosition(syntax.to),
            {
              class: sourceVisible
                ? 'markdown-input-syntax'
                : 'markdown-input-hidden',
              ...(!sourceVisible ? { 'aria-hidden': 'true' } : {})
            }
          )
        )
      }
    }

    if (widget && format.kind === 'rendered') {
      decorations.push(markdownWidget(format, widget, services.reportError))
    }

    added.push(...decorations)
  }

  result = result.remove(removed)

  return {
    decorations: result.add(state.doc, added),
    decorationCache,
    failedWidgets,
    anchor,
    widgets: [...widgets.keys()]
  }
}

const markdownContentRanges = (
  content: MarkdownFormat['content'],
  syntax: readonly MarkdownFormat['content'][]
) => {
  const ranges: MarkdownFormat['content'][] = []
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

export const mergeSyntaxRanges = (ranges: MarkdownFormat['content'][]) => {
  const merged: { from: number; to: number }[] = []

  for (const range of ranges.sort((a, b) => a.from - b.from)) {
    const previous = merged.at(-1)

    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to)
    } else {
      merged.push({ ...range })
    }
  }

  return merged
}
