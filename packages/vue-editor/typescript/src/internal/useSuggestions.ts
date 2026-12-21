import type { Editor } from '@tiptap/core'
import { shallowRef } from 'vue'

import type {
  EditorSuggestions,
  InputPart,
  SuggestionItem,
  SuggestionResult
} from '../types.js'
import {
  type DocumentRange,
  checkedDocumentRange,
  projectedRange
} from './input/coordinates.js'
import { editInput } from './input/editOperation.js'
import { editorTextBetween } from './input/text.js'

export interface SuggestionMenu<R> {
  readonly items: readonly SuggestionItem<R>[]
  readonly activeIndex: number
  select(index: number): boolean
}

export function useSuggestions<R>(options: {
  suggestions: EditorSuggestions<R> | undefined
  editor: () => Editor | undefined
  readonly: () => boolean
  isComposing: () => boolean
  insertParts: (parts: readonly InputPart<R>[], range: DocumentRange) => void
  onError: (error: unknown) => void
}) {
  const menu = shallowRef<SuggestionMenu<R>>()
  let pending: AbortController | undefined

  function hide() {
    const request = pending
    pending = undefined
    menu.value = undefined
    request?.abort()
  }

  function update() {
    hide()

    const editor = options.editor()
    const suggestions = options.suggestions

    if (
      !suggestions ||
      !editor ||
      editor.isDestroyed ||
      !editor.isFocused ||
      options.readonly() ||
      options.isComposing()
    ) {
      return
    }

    const { doc, selection } = editor.state
    const request = new AbortController()
    pending = request

    // A later edit may restore the same text and selection. Only this request can commit.
    const current = () =>
      pending === request &&
      !editor.isDestroyed &&
      editor.isFocused &&
      editor.state.doc === doc &&
      editor.state.selection.eq(selection) &&
      !options.readonly() &&
      !options.isComposing()

    const text = editorTextBetween(doc)
    const show = (result: SuggestionResult<R> | undefined) => {
      if (!current() || !result?.items.length) return

      const range = checkedDocumentRange(text, result.range)
      const items = Object.freeze([...result.items])

      menu.value = {
        items,
        activeIndex: 0,
        select(index) {
          const item = items[index]
          if (!item || !current()) return false

          hide()
          editInput(editor, () => options.insertParts(item.parts, range))
          return true
        }
      }
    }

    const fail = (error: unknown) => {
      if (!current()) return
      hide()
      options.onError(error)
    }

    try {
      const result = suggestions.query({
        text,
        selection: projectedRange(doc, selection),
        signal: request.signal
      })

      if (result && 'then' in result) {
        void result.then(show).catch(fail)
      } else {
        show(result)
      }
    } catch (error) {
      fail(error)
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const current = menu.value
    if (event.key === 'Escape') {
      hide()
      return !!current
    }

    if (
      !current ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return false
    }

    if (event.key === 'Enter' || event.key === 'Tab') {
      return current.select(current.activeIndex)
    }

    const delta =
      event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (!delta) return false

    const count = current.items.length
    menu.value = {
      ...current,
      activeIndex: (current.activeIndex + delta + count) % count
    }
    return true
  }

  return { menu, update, hide, onKeyDown }
}
