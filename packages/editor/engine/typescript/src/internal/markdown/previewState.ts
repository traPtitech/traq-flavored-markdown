import { type EditorState, PluginKey } from '@tiptap/pm/state'
import type { Decoration, DecorationSet } from '@tiptap/pm/view'

import { transactionMetadata } from '../input/metadata.js'
import type { MarkdownFormat, RenderedFormat } from './formats.js'
import type {
  CaretAnchor,
  FormatDisplay,
  PreviewContext
} from './previewDisplay.js'

export interface CachedDecoration {
  display: FormatDisplay
  decorations: Decoration[]
}

export type PreviewDecorations = {
  widgets: readonly RenderedFormat[]
  decorations: DecorationSet
  failedWidgets: ReadonlySet<RenderedFormat>
  decorationCache: ReadonlyMap<MarkdownFormat, CachedDecoration>
  anchor: (CaretAnchor & { decoration: Decoration }) | undefined
}

export type ReadyPreview = PreviewContext &
  PreviewDecorations & { phase: 'ready' }

export type PreviewState =
  | { phase: 'disabled'; decorations: DecorationSet; revealed: readonly [] }
  | ReadyPreview
  | {
      phase: 'composing'
      base: ReadyPreview
      decorations: DecorationSet
      revealed: PreviewContext['revealed']
    }

export const markdownPreviewKey = new PluginKey<PreviewState>('markdownPreview')

export function readyPreview(state: EditorState) {
  const preview = markdownPreviewKey.getState(state)
  return preview?.phase === 'ready' ? preview : undefined
}

export const markdownPreviewMetadata = transactionMetadata<{
  revealed?: PreviewState['revealed']
  failedWidgets?: readonly RenderedFormat[]
}>(markdownPreviewKey)
