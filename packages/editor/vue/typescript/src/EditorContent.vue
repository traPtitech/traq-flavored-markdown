<template>
  <div ref="host">
    <Teleport
      v-for="token in references.values()"
      :key="token.id"
      :to="token.host"
    >
      <slot
        name="reference"
        :reference="token.reference"
        :label="token.label()"
      />
    </Teleport>
  </div>
</template>

<script setup lang="ts" generic="R">
import type { Editor, EditorErrorEvent } from '@traq-flavored-markdown/editor'
import {
  computed,
  nextTick,
  shallowReactive,
  toRaw,
  useSlots,
  useTemplateRef,
  watch,
  watchEffect
} from 'vue'

import {
  optionId,
  popupFor,
  useSuggestionMenu
} from './internal/suggestions.js'

const props = defineProps<{
  editor: Editor<R>
  role?: 'textbox' | 'combobox' | undefined
  dir?: 'auto' | 'ltr' | 'rtl' | undefined
  placeholder?: string | undefined
  labelledBy?: string | undefined
  testId?: string | undefined
}>()

const emit = defineEmits<{
  keydown: [event: KeyboardEvent]
  keyup: [event: KeyboardEvent]
  beforeInput: [event: InputEvent]
  focus: []
  blur: []
  layoutChange: []
  error: [event: EditorErrorEvent]
}>()

const slots = useSlots()
const host = useTemplateRef('host')
const menu = useSuggestionMenu(() => props.editor)
const attributes = computed(() => {
  const popup = popupFor(props.editor).value
  const index = menu.value?.activeIndex
  const expanded = index !== undefined && popup !== undefined

  return {
    role: props.role ?? 'textbox',
    dir: props.dir ?? 'auto',
    ...(expanded
      ? {
          'aria-controls': popup,
          'aria-activedescendant': optionId(popup, index)
        }
      : {}),
    ...(props.role === 'combobox' ? { 'aria-expanded': String(expanded) } : {}),
    ...(props.labelledBy
      ? { 'aria-labelledby': props.labelledBy }
      : { 'aria-label': props.placeholder ?? '' }),
    'data-placeholder': props.placeholder ?? '',
    ...(props.testId ? { 'data-testid': props.testId } : {})
  }
})

let sequence = 0
const references = shallowReactive(
  new Map<
    HTMLElement,
    {
      id: number
      host: HTMLElement
      reference: R
      label: () => string
    }
  >()
)

function mountReference(host: HTMLElement, reference: R, label: () => string) {
  if (!slots.reference) {
    return watchEffect(
      () => {
        host.textContent = label()
      },
      { flush: 'sync' }
    )
  }

  references.set(host, { id: ++sequence, host, reference, label })
  return () => references.delete(host)
}

watch(
  [host, () => props.editor],
  ([element, editor], _previous, onCleanup) => {
    if (!element) return

    const input = toRaw(editor)
    let active = true
    let scheduled = false

    function scheduleLayoutChange() {
      if (!active || scheduled) return
      scheduled = true

      void nextTick(() => {
        scheduled = false
        if (active && !input.disposed) emit('layoutChange')
      })
    }

    onCleanup(() => {
      active = false
    })
    onCleanup(input.onError(event => emit('error', event)))

    const mounted = input.mount(element, {
      attributes: attributes.value,
      mountReference,
      onKeyDown: event => emit('keydown', event),
      onKeyUp: event => emit('keyup', event),
      onBeforeInput: event => emit('beforeInput', event),
      onFocus: () => emit('focus'),
      onBlur: () => emit('blur'),
      onLayoutChange: scheduleLayoutChange
    })
    const stop = watch(attributes, value => mounted.setAttributes(value))
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(scheduleLayoutChange)
    observer?.observe(element)

    onCleanup(() => {
      stop()
      observer?.disconnect()
      mounted.dispose()
    })
  },
  { flush: 'post' }
)
</script>
