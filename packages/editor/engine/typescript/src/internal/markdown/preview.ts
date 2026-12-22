import { Plugin } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'

import { markdownPreviewEvents } from './previewEvents.js'
import { markdownPreviewState } from './previewReducer.js'
import { type PreviewState, markdownPreviewKey } from './previewState.js'
import { restoreMarkdownSourceCaret } from './selection.js'
import { revealFailedWidgets } from './widget.js'

export { markdownPreviewKey } from './previewState.js'

export const markdownPreview = () =>
  new Plugin<PreviewState>({
    key: markdownPreviewKey,
    state: markdownPreviewState,

    view: () => ({
      update: (view, previousState) => {
        const preview = markdownPreviewKey.getState(view.state)
        const wasComposing =
          markdownPreviewKey.getState(previousState)?.composing
        if (wasComposing && !preview?.composing) revealFailedWidgets(view)

        if (
          preview?.enabled &&
          !view.composing &&
          (!preview.composing || !wasComposing)
        ) {
          restoreMarkdownSourceCaret(view)
        }
      }
    }),

    props: {
      ...markdownPreviewEvents,

      decorations: state => {
        const preview = markdownPreviewKey.getState(state)
        if (!preview?.enabled) return DecorationSet.empty

        return preview.compositionDecorations ?? preview.decorations
      }
    }
  })
