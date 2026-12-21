import type { EditorView } from '@tiptap/pm/view'
import { useTimeoutFn } from '@vueuse/core'

import { isComposingInput } from './composition.js'

export default function useInputComposition(options: {
  view: () => EditorView | undefined
  onChange: (composing: boolean) => void
  onSettled: () => void
}) {
  let pending = false
  let endedAt = -Infinity

  // DOM の取り込みが終わるまで、compositionend 後も編集コマンドを抑止する。
  const { start: settle, stop } = useTimeoutFn(
    () => {
      pending = false
      options.onChange(false)
      options.onSettled()
    },
    0,
    { immediate: false }
  )

  const isComposing = () =>
    isComposingInput(
      options.view() ?? { composing: false },
      undefined,
      () => pending
    )

  return {
    isComposing,

    isCompositionKeyEvent: (event: KeyboardEvent) =>
      isComposingInput(
        options.view() ?? { composing: false },
        event,
        () => pending
      ) ||
      (event.key === 'Enter' && performance.now() - endedAt < 50),

    start: () => {
      stop()
      pending = true
      options.onChange(true)
    },

    end: () => {
      endedAt = performance.now()
      settle()
    }
  }
}
