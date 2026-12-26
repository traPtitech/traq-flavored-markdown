import type { EditorView } from '@tiptap/pm/view'

import { isComposingInput } from './composition.js'

export function createCompositionTracker(options: {
  view: () => EditorView | undefined
  onChange: (composing: boolean) => void
  onSettled: () => void
}) {
  let pending = false
  let endedAt = -Infinity

  let timer: ReturnType<typeof setTimeout> | undefined

  function reset() {
    clearTimeout(timer)
    timer = undefined
    pending = false
    endedAt = -Infinity
  }

  const isComposing = () =>
    isComposingInput(
      options.view() ?? { composing: false },
      undefined,
      () => pending
    )

  return {
    reset,
    isComposing,

    isCompositionKeyEvent: (event: KeyboardEvent) =>
      isComposingInput(
        options.view() ?? { composing: false },
        event,
        () => pending
      ) ||
      (event.key === 'Enter' && performance.now() - endedAt < 50),

    start: () => {
      reset()
      pending = true
      options.onChange(true)
    },

    end: () => {
      clearTimeout(timer)
      endedAt = performance.now()

      // DOM の取り込みが終わるまで、compositionend 後も編集コマンドを抑止する。
      timer = setTimeout(() => {
        const ending = timer
        pending = false
        options.onChange(false)
        if (timer !== ending) return

        timer = undefined
        options.onSettled()
      }, 0)
    }
  }
}
