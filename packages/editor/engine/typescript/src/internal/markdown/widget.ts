import { Decoration, type EditorView } from '@tiptap/pm/view'

import { toDocumentPosition } from '../input/coordinates.js'
import type { MarkdownFormat } from './formats.js'
import {
  type WidgetContent,
  markdownPreviewKey,
  markdownPreviewMetadata
} from './previewState.js'

const mounted = new WeakMap<Node, ReturnType<WidgetContent['mount']>>()
const failures = new WeakMap<EditorView, Set<() => number | undefined>>()

export const markdownWidget = (
  format: Extract<MarkdownFormat, { kind: 'rendered' }>,
  content: WidgetContent,
  reportError: ((error: unknown) => void) | undefined
) => {
  const className = `markdown-input-${format.classSuffix}`
  const { text } = format.replacement

  return Decoration.widget(
    toDocumentPosition(format.content.from),
    (view, getPos) => {
      const host = view.dom.ownerDocument.createElement('span')
      host.className = `${className} markdown-body`

      try {
        mounted.set(host, content.mount(host))
      } catch (error) {
        host.textContent = text

        const pending = failures.get(view)
        if (pending) {
          pending.add(getPos)
        } else {
          failures.set(view, new Set([getPos]))
          revealFailedWidgets(view)
        }

        reportError?.(error)
      }

      return host
    },
    {
      ...(content.key === undefined
        ? {}
        : { key: `${className}:${content.key}` }),
      // 原文を開く際にも、先頭のカーソル用要素を同じ DOM に残す。
      side: 2,
      destroy(host) {
        const handle = mounted.get(host)
        mounted.delete(host)

        try {
          handle?.dispose()
        } catch (error) {
          reportError?.(error)
        }
      }
    }
  )
}

// DOM 更新中の再入を避け、まだ表示中の失敗箇所だけをまとめて原文に戻す。
export function revealFailedWidgets(view: EditorView) {
  const pending = failures.get(view)
  if (!pending) return

  queueMicrotask(() => {
    if (view.isDestroyed || failures.get(view) !== pending) return
    const preview = markdownPreviewKey.getState(view.state)
    if (preview?.phase === 'composing') return

    failures.delete(view)
    if (preview?.phase !== 'ready') return

    const positions = new Set([...pending].map(getPos => getPos()))
    const failedWidgets = preview.widgets.filter(format =>
      positions.has(toDocumentPosition(format.content.from))
    )

    if (failedWidgets.length) {
      view.dispatch(
        markdownPreviewMetadata.set(view.state.tr, { failedWidgets })
      )
    }
  })
}
