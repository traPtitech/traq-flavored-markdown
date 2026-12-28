import { type EditorState, PluginKey } from '@tiptap/pm/state'
import type { Decoration, DecorationSet } from '@tiptap/pm/view'

import { transactionMetadata } from '../input/metadata.js'
import type { PreviewContext } from './editing.js'
import type { MarkdownFormat, RenderedFormat } from './formats.js'
import type { MarkdownServices } from './services.js'

export type WidgetContent = ReturnType<MarkdownServices['render']>

export interface CachedDecoration {
  visible: boolean
  active: boolean
  decorations: Decoration[]
  widget: WidgetContent | undefined
}

export type PreviewDecorations = {
  widgets: readonly RenderedFormat[]
  decorations: DecorationSet
  failedWidgets: ReadonlySet<MarkdownFormat>

  decorationCache: ReadonlyMap<MarkdownFormat, CachedDecoration>

  anchor?:
    { position: number; side: number; decoration: Decoration } | undefined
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
  failedWidgets?: readonly MarkdownFormat[]
}>(markdownPreviewKey)
