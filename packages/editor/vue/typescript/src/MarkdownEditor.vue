<template>
  <div
    class="markdown-editor"
    :dir="dir"
    @mousedown.left.self.prevent="focus()"
  >
    <EditorContent
      :editor="editor"
      :role="role"
      :dir="dir"
      :placeholder="placeholder"
      :labelled-by="labelledBy"
      :test-id="testId"
      @keydown="emit('keydown', $event)"
      @keyup="emit('keyup', $event)"
      @before-input="emit('beforeInput', $event)"
      @focus="emit('focus')"
      @blur="emit('blur')"
      @layout-change="emit('layoutChange')"
      @error="emit('error', $event)"
    >
      <template v-if="$slots.reference" #reference="token">
        <slot name="reference" v-bind="token" />
      </template>
    </EditorContent>
    <SuggestionMenu :editor="editor">
      <template v-if="$slots.suggestions" #default="menu">
        <slot name="suggestions" v-bind="menu" />
      </template>
    </SuggestionMenu>
  </div>
</template>

<script setup lang="ts" generic="R">
import {
  type Editor,
  type EditorConfig,
  type EditorErrorEvent,
  type EditorMode,
  modes
} from '@traq-flavored-markdown/editor'
import { computed, onScopeDispose, toRaw, watch } from 'vue'

import EditorContent from './EditorContent.vue'
import SuggestionMenu from './SuggestionMenu.vue'
import { useMarkdownEditor } from './useMarkdownEditor.js'

type Owned = {
  editor?: never
  modelValue?: string
  documentKey?: string | number | undefined
  config?: EditorConfig<R>
  mode?: EditorMode
  singleLine?: boolean
  readonly?: boolean
}

type External = {
  editor: Editor<R>
  modelValue?: never
  documentKey?: never
  config?: never
  mode?: never
  singleLine?: never
  readonly?: never
}

const props = defineProps<
  (Owned | External) & {
    role?: 'textbox' | 'combobox'
    dir?: 'auto' | 'ltr' | 'rtl'
    placeholder?: string
    labelledBy?: string | undefined
    testId?: string
  }
>()

const emit = defineEmits<{
  'update:modelValue': [source: string]
  keydown: [event: KeyboardEvent]
  keyup: [event: KeyboardEvent]
  beforeInput: [event: InputEvent]
  focus: []
  blur: []
  layoutChange: []
  error: [event: EditorErrorEvent]
}>()

const owned = props.editor
  ? undefined
  : useMarkdownEditor<R>({
      config: toRaw(props.config ?? {}),
      document: { key: props.documentKey, source: props.modelValue ?? '' },
      singleLine: props.singleLine ?? false,
      readonly: props.readonly ?? false,
      mode: props.mode ?? modes.inline,
      onChange({ previous, current, origin }) {
        const input =
          origin === 'external'
            ? (props.modelValue ?? '')
            : previous.document.source

        if (current.document.source !== input) {
          emit('update:modelValue', current.document.source)
        }
      }
    })

if (owned) {
  let pendingSource: string | undefined
  onScopeDispose(
    owned.onCompositionEnd(() => {
      const source = pendingSource
      pendingSource = undefined
      if (source !== undefined) owned.replaceSource(source)
    })
  )

  watch(
    [() => props.modelValue, () => props.documentKey],
    ([source = '', key]) => {
      const current = owned.snapshot.document

      if (key !== current.key) {
        pendingSource = undefined
        owned.openDocument({ key, source })
        return
      }

      // A v-model echo must preserve an external edit queued during composition.
      if (source === current.source) return
      if (owned.composing) pendingSource = source
      else owned.replaceSource(source)
    }
  )

  watch(
    () => props.mode,
    mode => owned.setMode(mode ?? modes.inline)
  )
  watch(
    () => props.readonly,
    value => owned.setReadonly(!!value)
  )
}

const editor = computed(() => {
  const current = props.editor ?? owned
  if (!current || (owned && props.editor)) {
    throw new Error('Remount MarkdownEditor to change editor ownership')
  }

  return toRaw(current)
})

const focus = (position?: 'end') => editor.value.focus(position)

defineExpose({ editor, focus })
</script>
