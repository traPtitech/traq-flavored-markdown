<template>
  <div
    class="markdown-editor"
    :data-readonly="readonly"
    :dir="dir"
    @mousedown.left.self.prevent="handle.focus()"
  >
    <EditorContent
      v-bind="editor ? { editor } : {}"
      class="markdown-editor-content"
    />
    <slot
      v-if="menu"
      name="suggestions"
      :popup-id="popupId"
      :option-id="optionId"
      :items="menu.items"
      :active-index="menu.activeIndex"
      :select="menu.select"
    >
      <ul :id="popupId" role="listbox">
        <li
          v-for="(item, index) in menu.items"
          :id="optionId(index)"
          :key="index"
          role="option"
          :aria-selected="menu.activeIndex === index"
          @mousedown.prevent
          @click="menu.select(index)"
        >
          {{ item.label }}
        </li>
      </ul>
    </slot>
    <span class="markdown-editor-announcement" aria-live="polite">{{
      menu?.items[menu.activeIndex]?.label ?? ''
    }}</span>
  </div>
</template>

<script setup lang="ts" generic="R">
import { EditorContent } from '@tiptap/vue-3'
import { useId } from 'vue'

import useMarkdownEditor from './internal/useMarkdownEditor.js'
import type { EditorConfig } from './types.js'

const props = withDefaults(
  defineProps<{
    /** Fixed for this mount. Services are owned and disposed by the host. */
    config?: EditorConfig<R>
    singleLine?: boolean
    role?: 'textbox' | 'combobox'
    dir?: 'auto' | 'ltr' | 'rtl'
    placeholder?: string
    labelledBy?: string
    readonly?: boolean
    markdown?: boolean
    documentKey?: string | number | undefined
    testId?: string
  }>(),
  {
    singleLine: false,
    role: 'textbox',
    placeholder: '',
    readonly: false,
    markdown: true
  }
)

const model = defineModel<string>({ default: '' })

const emit = defineEmits<{
  keydown: [event: KeyboardEvent]
  keyup: [event: KeyboardEvent]
  beforeInput: [event: InputEvent]
  focus: []
  blur: []
  layoutChange: []
  error: [error: unknown]
}>()

const popupId = useId()
const optionId = (index: number) => `${popupId}-${index}`

const { editor, menu, handle } = useMarkdownEditor<R>({
  model,
  props,
  config: props.config ?? {},

  attributes: activeIndex => {
    const expanded = activeIndex !== undefined

    return {
      role: props.role,
      tabindex: '0',
      dir: props.dir ?? 'auto',
      ...(props.config?.suggestions
        ? {
            'aria-autocomplete': 'list',
            'aria-haspopup': 'listbox',
            ...(expanded
              ? {
                  'aria-controls': popupId,
                  'aria-activedescendant': optionId(activeIndex)
                }
              : {})
          }
        : {}),
      ...(props.role === 'combobox'
        ? { 'aria-expanded': String(expanded) }
        : {}),
      ...(props.labelledBy
        ? { 'aria-labelledby': props.labelledBy }
        : { 'aria-label': props.placeholder }),
      'aria-readonly': String(props.readonly),
      'aria-multiline': String(!props.singleLine),
      'data-placeholder': props.placeholder,
      ...(props.testId ? { 'data-testid': props.testId } : {})
    }
  },

  onKeyDown: event => emit('keydown', event),
  onKeyUp: event => emit('keyup', event),
  onBeforeInput: event => emit('beforeInput', event),
  onFocus: () => emit('focus'),
  onBlur: () => emit('blur'),
  onLayoutChange: () => emit('layoutChange'),
  onError: error => emit('error', error)
})

defineExpose(handle)
</script>

<style src="./style.css"></style>
