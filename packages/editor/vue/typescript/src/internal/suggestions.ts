import {
  type Editor,
  type SuggestionMenuState,
  suggestionsOf
} from '@traq-flavored-markdown/editor'
import { type ShallowRef, shallowRef, toRaw, watch } from 'vue'

const popups = new WeakMap<object, ShallowRef<string | undefined>>()

// The input and menu may be rendered under different Vue parents.
export function popupFor<R>(editor: Editor<R>) {
  const owner = toRaw(editor)
  let popup = popups.get(owner)

  if (!popup) {
    popup = shallowRef<string>()
    popups.set(owner, popup)
  }

  return popup
}

export function useSuggestionMenu<R>(editor: () => Editor<R>) {
  const menu = shallowRef<SuggestionMenuState<R>>()

  watch(
    editor,
    (current, _previous, onCleanup) => {
      const suggestions = suggestionsOf(toRaw(current))
      menu.value = suggestions.menu
      onCleanup(
        suggestions.subscribe(next => {
          menu.value = next
        })
      )
    },
    { immediate: true }
  )

  return menu
}

export const optionId = (popup: string, index: number) => `${popup}-${index}`
