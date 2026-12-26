import type { Editor } from '@tiptap/core'

import type {
  EditorSuggestions,
  InputPart,
  Editor as MarkdownEditor,
  SuggestionController,
  SuggestionMenuState,
  SuggestionResult
} from '../types.js'
import type { CaptureError } from './editorEvents.js'
import {
  type DocumentRange,
  checkedDocumentRange,
  projectedRange
} from './input/coordinates.js'
import { editInput } from './input/editOperation.js'
import { editorTextBetween } from './input/text.js'

export function suggestionsOf<R>(
  editor: MarkdownEditor<R>
): SuggestionController<R> {
  return editor.suggestions
}

export function createSuggestionController<R>(options: {
  suggestions: EditorSuggestions<R> | undefined
  editor: () => Editor | undefined
  readonly: () => boolean
  isComposing: () => boolean
  insertParts: (parts: readonly InputPart<R>[], range: DocumentRange) => void
  captureError: CaptureError
}) {
  const listeners = new Set<
    (value: SuggestionMenuState<R> | undefined) => void
  >()
  let menu: SuggestionMenuState<R> | undefined
  let pending: AbortController | undefined
  let deferred: (() => boolean) | undefined

  function publish(value: SuggestionMenuState<R> | undefined) {
    if (menu === value) return

    menu = value && Object.freeze(value)
    for (const listener of listeners) listener(menu)
  }

  function hide() {
    const request = pending
    pending = undefined
    deferred = undefined
    publish(undefined)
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
      options.readonly()
    ) {
      return
    }

    const { doc, selection } = editor.state
    const query = {
      text: editorTextBetween(doc),
      selection: projectedRange(doc, selection)
    }

    const request = new AbortController()
    const report = options.captureError('suggestions')
    pending = request

    // A later edit may restore the same text and selection. Only this request can commit.
    const current = () =>
      pending === request &&
      !editor.isDestroyed &&
      editor.isFocused &&
      editor.state.doc === doc &&
      editor.state.selection.eq(selection) &&
      !options.readonly()

    const { text } = query
    const show = (result: SuggestionResult<R> | undefined) => {
      if (!current() || !result?.items.length) return

      const range = checkedDocumentRange(text, result.range)
      const items = Object.freeze([...result.items])

      publish({
        items,
        activeIndex: 0,
        select(index) {
          const item = items[index]
          if (!item || !current()) return false

          const commit = () => {
            if (!current() || options.isComposing()) return false

            hide()

            try {
              editInput(editor, () => options.insertParts(item.parts, range))
              return true
            } catch (error) {
              report(error)
              return false
            }
          }

          if (!options.isComposing()) return commit()

          deferred = commit
          return true
        }
      })
    }

    const fail = (error: unknown) => {
      if (!current()) return
      hide()
      report(error)
    }

    try {
      const duringComposition = suggestions.duringComposition
      const allowed =
        !options.isComposing() ||
        (typeof duringComposition === 'function'
          ? duringComposition.call(suggestions, query)
          : duringComposition)

      if (!current()) return

      if (!allowed) {
        hide()
        return
      }

      const result = suggestions.query({
        ...query,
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
    const current = menu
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
    publish({
      ...current,
      activeIndex: (current.activeIndex + delta + count) % count
    })
    return true
  }

  function settle() {
    const commit = deferred
    deferred = undefined
    if (!commit?.()) update()
  }

  return {
    get menu() {
      return menu
    },
    subscribe(listener: (value: SuggestionMenuState<R> | undefined) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    update,
    hide,
    settle,
    onKeyDown
  }
}
