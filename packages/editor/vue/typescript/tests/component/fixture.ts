import type { Editor as TiptapEditor } from '@tiptap/core'
import type { EditorConfig } from '@traq-flavored-markdown/editor'
import { type VueWrapper, mount } from '@vue/test-utils'
import { afterEach } from 'vitest'
import { nextTick } from 'vue'

import {
  type TestReference,
  encodeReference,
  referenceCodec
} from '../../../../engine/typescript/tests/helpers/references.js'
import MarkdownEditor from '../../src/MarkdownEditor.vue'
import type { MarkdownEditorHandle } from '../../src/useMarkdownEditor.js'

export const embedded = encodeReference({ key: 'stable-key', label: '@alice' })
type InputWrapper = Omit<VueWrapper, 'vm'> & {
  vm: MarkdownEditorHandle<TestReference>
}
const wrappers: InputWrapper[] = []

export const makeInput = async ({
  source = '',
  mode = 'multiline',
  config
}: {
  source?: string
  mode?: 'multiline' | 'single-line'
  config?: Partial<EditorConfig<TestReference>>
} = {}) => {
  const wrapper = mount(MarkdownEditor<TestReference>, {
    attachTo: document.body,
    props: {
      modelValue: source,
      singleLine: mode === 'single-line',
      role: mode === 'single-line' ? 'combobox' : 'textbox',
      placeholder: 'input',
      mode: 'source',
      config: {
        references: {
          codec: referenceCodec,
          label: reference => reference.label
        },
        ...config
      },

      'onUpdate:modelValue': (value: string) => {
        void wrapper.setProps({ modelValue: value })
      }
    }
  }) as unknown as InputWrapper

  wrappers.push(wrapper)
  await nextTick()
  return wrapper
}

export function tiptapOf(element: HTMLElement | undefined) {
  const editor = (
    element as (HTMLElement & { editor?: TiptapEditor }) | undefined
  )?.editor
  if (!editor) throw new Error('Missing mounted editor')
  return editor
}

export const getEditor = (wrapper: InputWrapper) =>
  tiptapOf(wrapper.vm.editor.element)

export const focus = async (wrapper: InputWrapper) => {
  wrapper.vm.editor.element?.focus()
  await nextTick()
}

export function paste(element: HTMLElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: () => text, files: [] }
  })
  element.dispatchEvent(event)
  return event
}

export const press = (
  wrapper: InputWrapper,
  key: string,
  options: KeyboardEventInit = {}
) =>
  wrapper.vm.editor.element?.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options
    })
  )

export const lastValue = (wrapper: InputWrapper) =>
  wrapper.emitted('update:modelValue')?.at(-1)?.[0]

export const installMarkdownEditorFixture = () =>
  afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))
