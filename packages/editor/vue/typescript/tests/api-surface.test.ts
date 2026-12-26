import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { effectScope, h, nextTick, ref } from 'vue'

import { type Task, taskCodec } from '../../examples/tasks/tasks.js'
import {
  EditorContent,
  MarkdownEditor,
  type MarkdownEditorHandle,
  SuggestionMenu,
  createEditor,
  selection,
  useMarkdownEditor
} from '../src/index.js'

it('owns an editor for the lifetime of a composable scope', () => {
  const scope = effectScope()
  const editor = scope.run(() =>
    useMarkdownEditor({ document: { source: 'example' } })
  )
  expect(editor?.snapshot.document.source).toBe('example')
  scope.stop()
  expect(editor?.disposed).toBe(true)
})

it('disposes an internal editor but only detaches an externally owned editor', async () => {
  const own = mount(MarkdownEditor)
  await nextTick()
  const internal = (own.vm as unknown as MarkdownEditorHandle).editor
  own.unmount()
  expect(internal.disposed).toBe(true)

  const editor = createEditor({ document: { source: 'draft' } })
  const first = mount(MarkdownEditor<never>, { props: { editor } })
  await nextTick()
  expect((first.vm as unknown as MarkdownEditorHandle).editor).toBe(editor)
  editor.setSelection(selection.cursor(5))
  editor.insert('!')
  first.unmount()
  expect(editor.disposed).toBe(false)
  expect(editor.element).toBeUndefined()

  const next = mount(EditorContent<never>, { props: { editor } })
  await nextTick()
  expect(next.text()).toBe('draft!')
  expect(editor.undo()).toBe(true)
  expect(next.text()).toBe('draft')
  next.unmount()
  editor.dispose()
})

it('forwards errors once from the active borrowed editor after a replacement', async () => {
  const cause = new Error('cannot analyze this draft')
  const analyze = vi.fn(() => {
    throw cause
  })

  const failingEditor = (key: string) =>
    createEditor({
      document: { key, source: 'Draft' },
      mode: 'source',
      config: {
        markdown: {
          analyze,
          render() {
            throw new Error('Unexpected preview')
          }
        }
      }
    })

  const first = failingEditor('one')
  const second = failingEditor('two')
  const onError = vi.fn()
  const wrapper = mount(MarkdownEditor<never>, {
    props: { editor: first, onError }
  })

  await nextTick()
  expect(analyze).not.toHaveBeenCalled()
  expect(first.analysis.status).toBe('failed')
  await nextTick()
  const initial = { operation: 'analysis', documentKey: 'one', cause }
  expect(onError).toHaveBeenCalledExactlyOnceWith(initial)

  await wrapper.setProps({ editor: second })
  expect(second.analysis.status).toBe('failed')
  await nextTick()
  expect(onError).toHaveBeenLastCalledWith({
    operation: 'analysis',
    documentKey: 'two',
    cause
  })

  const input = mount(EditorContent<never>, { props: { editor: first } })
  await nextTick()
  expect(input.emitted('error')).toEqual([[initial]])
  expect(analyze).toHaveBeenCalledTimes(2)

  first.openDocument({ key: 'next', source: 'Another draft' })
  expect(first.analysis.status).toBe('failed')
  await nextTick()
  expect(input.emitted('error')).toEqual([
    [initial],
    [{ operation: 'analysis', documentKey: 'next', cause }]
  ])

  expect(onError).toHaveBeenCalledTimes(2)
  input.unmount()
  wrapper.unmount()
  first.dispose()
  second.dispose()
})

it('returns each normalized source once and ignores model echoes', async () => {
  const wrapper = mount(MarkdownEditor<string>, {
    props: {
      modelValue: 'first @@',
      config: {
        references: {
          codec: {
            encode: () => '@@',
            *scan(source: string) {
              const from = source.indexOf('@@')
              if (from >= 0) yield { from, to: from + 2, reference: 'Alice' }
            }
          },
          label: name => name,
          normalize: () => [{ index: 1, text: 'Alice' }]
        }
      }
    }
  })

  await nextTick()
  expect(wrapper.emitted('update:modelValue')).toEqual([['first Alice']])
  await wrapper.setProps({ modelValue: 'first Alice' })
  await wrapper.setProps({ modelValue: 'bar @@' })
  await wrapper.setProps({ modelValue: 'bar Alice' })
  await wrapper.setProps({ modelValue: 'bar @@', documentKey: 'other' })
  await wrapper.setProps({ modelValue: 'bar Alice' })
  await wrapper.setProps({ modelValue: 'unchanged' })
  expect(wrapper.emitted('update:modelValue')).toEqual([
    ['first Alice'],
    ['bar Alice'],
    ['bar Alice']
  ])
  wrapper.unmount()
})

it('keeps external edits undoable when the document key is omitted', async () => {
  const wrapper = mount(MarkdownEditor, { props: { modelValue: 'first' } })
  await nextTick()
  const { editor } = wrapper.vm as unknown as MarkdownEditorHandle
  await wrapper.setProps({ modelValue: 'second' })
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('first')
  wrapper.unmount()
})

it('keeps the current draft and its history when a new draft fails to decode', async () => {
  const editor = createEditor<Task>({
    config: {
      references: {
        codec: {
          ...taskCodec,
          scan(source) {
            if (source === 'invalid') throw new Error('invalid draft')
            return taskCodec.scan(source)
          }
        },
        label: task => task.title
      }
    }
  })
  const input = mount(EditorContent<Task>, { props: { editor } })
  await nextTick()
  editor.insert('draft')
  const before = editor.snapshot
  expect(() => editor.openDocument({ key: 'new', source: 'invalid' })).toThrow(
    'invalid draft'
  )
  expect(editor.snapshot).toBe(before)

  editor.setReadonly(true)
  expect(editor.undo()).toBe(false)
  editor.setReadonly(false)
  expect(editor.undo()).toBe(true)
  editor.setReadonly(true)
  expect(editor.redo()).toBe(false)
  editor.setReadonly(false)
  expect(editor.redo()).toBe(true)
  editor.openDocument({ key: 'new', source: 'draft' })
  expect(editor.undo()).toBe(false)

  input.unmount()
  editor.dispose()
})

it('connects an independently mounted suggestion menu to the active input', async () => {
  const editor = createEditor({
    config: {
      suggestions: {
        query: ({ selection }) => ({
          range: selection,
          items: [{ label: 'pick', parts: [{ type: 'text', text: '!' }] }]
        })
      }
    }
  })
  const input = mount(EditorContent<never>, {
    attachTo: document.body,
    props: { editor }
  })
  const menu = mount(SuggestionMenu<never>, {
    attachTo: document.body,
    props: { editor }
  })
  await nextTick()
  editor.element?.focus()
  await nextTick()
  const option = menu.get('[role=option]')
  expect(editor.element?.getAttribute('aria-activedescendant')).toBe(
    option.attributes('id')
  )
  await option.trigger('click')
  expect(editor.snapshot.document.source).toBe('!')
  menu.unmount()
  await nextTick()
  expect(editor.element?.hasAttribute('aria-controls')).toBe(false)
  input.unmount()
  editor.dispose()
})

it.each([false, true])(
  'refreshes a label without a document change, slot %s',
  async custom => {
    const name = ref('old')
    const wrapper = mount(MarkdownEditor<Task>, {
      props: {
        modelValue: '[[task:017]]',
        config: { references: { codec: taskCodec, label: () => name.value } }
      },
      slots: custom
        ? {
            reference: ({
              label,
              reference
            }: {
              label: string
              reference: Task
            }) => h('strong', `${reference.number} ${label}`)
          }
        : {}
    })
    await nextTick()
    const { editor } = wrapper.vm as unknown as MarkdownEditorHandle<Task>
    const original = editor.snapshot.document
    const token = wrapper.get('.reference-token')
    expect(token.text()).toBe(custom ? '17 old' : 'old')
    name.value = 'new'
    await nextTick()
    expect(token.text()).toBe(custom ? '17 new' : 'new')
    expect(editor.snapshot.document).toBe(original)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  }
)
