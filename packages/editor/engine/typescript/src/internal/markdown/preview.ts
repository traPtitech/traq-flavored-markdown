import { Plugin } from '@tiptap/pm/state'
import { DecorationSet } from '@tiptap/pm/view'

import { markdownPreviewEvents } from './previewEvents.js'
import { markdownPreviewState } from './previewReducer.js'
import { type PreviewState, markdownPreviewKey } from './previewState.js'
import { restoreMarkdownSourceCaret } from './selection.js'
import { revealFailedWidgets } from './widget.js'

export const markdownPreview = () =>
  new Plugin<PreviewState>({
    key: markdownPreviewKey,
    state: markdownPreviewState,

    view: () => ({
      update: (view, previousState) => {
        const preview = markdownPreviewKey.getState(view.state)
        const wasComposing =
          markdownPreviewKey.getState(previousState)?.phase === 'composing'
        if (wasComposing && preview?.phase !== 'composing') {
          revealFailedWidgets(view)
        }

        if (
          preview &&
          preview.phase !== 'disabled' &&
          !view.composing &&
          (preview.phase === 'ready' || !wasComposing)
        ) {
          restoreMarkdownSourceCaret(view)
        }
      }
    }),

    props: {
      ...markdownPreviewEvents,

      decorations: state =>
        markdownPreviewKey.getState(state)?.decorations ?? DecorationSet.empty
    }
  })
