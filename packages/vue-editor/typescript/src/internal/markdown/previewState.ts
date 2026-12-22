import { PluginKey } from '@tiptap/pm/state'
import type { Decoration, DecorationSet } from '@tiptap/pm/view'

import { transactionMetadata } from '../input/metadata.js'
import type { MarkdownEditingState } from './editing.js'
import type { MarkdownFormat } from './formats.js'

export type PreviewDecorations = MarkdownEditingState & {
  decorations: DecorationSet
  failedWidgets: ReadonlySet<MarkdownFormat>

  decorationCache: Map<
    MarkdownFormat,
    {
      visible: boolean
      active: boolean
      decorations: Decoration[]
      html: string | undefined
    }
  >

  anchor?:
    { position: number; side: number; decoration: Decoration } | undefined
  syntax: MarkdownFormat['content'][]
}

export type PreviewState = PreviewDecorations &
  (
    | { enabled: true; composing: true; compositionDecorations: DecorationSet }
    | { enabled: false; composing: true; compositionDecorations?: undefined }
    | { composing: false; compositionDecorations?: undefined }
  )

export const markdownPreviewKey = new PluginKey<PreviewState>('markdownPreview')

export const markdownPreviewMetadata =
  transactionMetadata<Partial<Pick<PreviewState, 'revealed'>>>(
    markdownPreviewKey
  )
