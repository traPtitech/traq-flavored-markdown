<template>
  <slot
    v-if="menu"
    :popup-id="popupId"
    :option-id="itemId"
    :items="menu.items"
    :active-index="menu.activeIndex"
    :confirm="menu.confirm"
  >
    <ul :id="popupId" role="listbox">
      <li
        v-for="(item, index) in menu.items"
        :id="itemId(index)"
        :key="index"
        role="option"
        :aria-selected="menu.activeIndex === index"
        @mousedown.prevent
        @click="menu.confirm(index)"
      >
        {{ item.label }}
      </li>
    </ul>
  </slot>
  <span class="markdown-editor-announcement" aria-live="polite">{{
    menu?.items[menu.activeIndex]?.label ?? ''
  }}</span>
</template>

<script setup lang="ts" generic="R">
import type { Editor } from '@traq-flavored-markdown/editor'
import { useId, watch } from 'vue'

import {
  optionId,
  popupFor,
  useSuggestionMenu
} from './internal/suggestions.js'

const props = defineProps<{ editor: Editor<R> }>()
const menu = useSuggestionMenu(() => props.editor)
const popupId = useId()
const itemId = (index: number) => optionId(popupId, index)

watch(
  () => props.editor,
  (editor, _previous, onCleanup) => {
    const popup = popupFor(editor)
    popup.value = popupId
    onCleanup(() => {
      if (popup.value === popupId) popup.value = undefined
    })
  },
  { immediate: true }
)
</script>
