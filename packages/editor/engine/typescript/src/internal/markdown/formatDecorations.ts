import { Decoration } from '@tiptap/pm/view'

import { toDocumentPosition } from '../input/coordinates.js'
import type { MarkdownFormat, MarkdownLayout } from './formats.js'
import {
  type CaretAnchor,
  type FormatDisplay,
  styledRanges
} from './previewDisplay.js'
import type { MarkdownServices } from './services.js'
import { markdownWidget } from './widget.js'

export function caretDecoration({ offset, side }: CaretAnchor) {
  return Decoration.widget(
    toDocumentPosition(offset),
    view => {
      const span = view.dom.ownerDocument.createElement('span')
      span.className = 'markdown-input-caret-anchor'
      span.setAttribute('aria-hidden', 'true')
      span.textContent = '\u200B'
      return span
    },
    { key: `markdown-input-caret-anchor:${side}`, side }
  )
}

export function formatDecorations(
  format: MarkdownFormat,
  display: FormatDisplay,
  syntax: MarkdownLayout['syntax'],
  reportError: MarkdownServices['reportError']
) {
  const decorations: Decoration[] = []

  if (
    format.container &&
    (format.container.quoteDepth || format.container.indent)
  ) {
    const { quoteDepth, indent } = format.container

    decorations.push(
      Decoration.widget(
        toDocumentPosition(format.from),
        view => {
          const guide = view.dom.ownerDocument.createElement('span')
          guide.className = 'markdown-input-container-guide'
          guide.setAttribute('aria-hidden', 'true')
          guide.style.paddingInlineEnd = `${indent}ch`

          for (let depth = 0; depth < quoteDepth; depth++) {
            const bar = guide.ownerDocument.createElement('span')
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

  if (format.kind === 'source-only') {
    decorations.push(
      Decoration.inline(
        toDocumentPosition(format.from),
        toDocumentPosition(format.to),
        {
          class: 'markdown-input-source'
        }
      )
    )

    return decorations
  }

  const className = 'markdown-input-' + format.classSuffix

  for (const range of styledRanges(format, syntax)) {
    decorations.push(
      Decoration.inline(
        toDocumentPosition(range.from),
        toDocumentPosition(range.to),
        {
          class:
            className + (display === 'active' ? ' markdown-input-active' : '')
        }
      )
    )
  }

  if (format.kind === 'rendered' && typeof display !== 'string') {
    decorations.push(
      Decoration.inline(
        toDocumentPosition(format.content.from),
        toDocumentPosition(format.content.to),
        {
          class: 'markdown-input-hidden',
          'aria-hidden': 'true'
        }
      ),
      markdownWidget(format, display, reportError)
    )
  } else if (format.kind !== 'rendered' || format.block) {
    for (const range of format.syntax) {
      if (range.from >= range.to) continue

      decorations.push(
        Decoration.inline(
          toDocumentPosition(range.from),
          toDocumentPosition(range.to),
          {
            class: 'markdown-input-syntax'
          }
        )
      )
    }
  }

  return decorations
}
