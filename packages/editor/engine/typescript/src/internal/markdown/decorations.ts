import type { EditorState } from '@tiptap/pm/state'
import { type Decoration, DecorationSet } from '@tiptap/pm/view'

import { documentToProjectedRange } from '../input/coordinates.js'
import { caretDecoration, formatDecorations } from './formatDecorations.js'
import type { MarkdownFormat, RenderedFormat } from './formats.js'
import {
  type PreviewContext,
  caretAnchor,
  formatDisplay,
  visibleWidgets
} from './previewDisplay.js'
import type {
  CachedDecoration,
  PreviewDecorations,
  ReadyPreview
} from './previewState.js'
import { requireMarkdownServices } from './services.js'

export function buildMarkdownDecorations(
  state: EditorState,
  preview: PreviewContext,
  previous?: ReadyPreview,
  failures: readonly RenderedFormat[] = []
): PreviewDecorations {
  const reusable = previous?.layout === preview.layout ? previous : undefined
  const selection = documentToProjectedRange(state.doc, state.selection)
  const services = requireMarkdownServices(state)
  const failedWidgets = new Set(reusable?.failedWidgets)

  for (const format of failures) failedWidgets.add(format)

  const widgets = visibleWidgets(preview, selection, format => {
    if (failedWidgets.has(format)) return

    const cached = reusable?.decorationCache.get(format)
    if (cached && typeof cached.display !== 'string') return cached.display

    try {
      const { document, node } = format.replacement
      return services.render(document, node)
    } catch (error) {
      failedWidgets.add(format)
      services.reportError?.(error)
      return
    }
  })

  const added: Decoration[] = []
  const removed: Decoration[] = []
  const decorationCache = new Map<MarkdownFormat, CachedDecoration>()
  const caret = caretAnchor(preview, selection)
  let anchor = reusable?.anchor

  if (anchor?.offset !== caret?.offset || anchor?.side !== caret?.side) {
    if (anchor) removed.push(anchor.decoration)

    anchor = caret && { ...caret, decoration: caretDecoration(caret) }
    if (anchor) added.push(anchor.decoration)
  }

  for (const format of preview.layout.formats) {
    const display = formatDisplay(format, preview, selection, widgets)
    const cached = reusable?.decorationCache.get(format)

    if (cached?.display === display) {
      decorationCache.set(format, cached)
      continue
    }

    if (cached) removed.push(...cached.decorations)

    const decorations = formatDecorations(
      format,
      display,
      preview.layout.syntax,
      services.reportError
    )
    decorationCache.set(format, { display, decorations })
    added.push(...decorations)
  }

  const current = reusable?.decorations ?? DecorationSet.empty

  return {
    decorations: current.remove(removed).add(state.doc, added),
    decorationCache,
    failedWidgets,
    anchor,
    widgets: [...widgets.keys()]
  }
}
