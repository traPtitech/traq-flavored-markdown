import { redo, undo } from '@tiptap/pm/history'
import {
  type EditorConfig,
  type InsertionPart,
  type SuggestionResult,
  createEditorConfig,
  selection
} from '@traq-flavored-markdown/editor'
import { mount } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { type Task, taskCodec, tasks } from '../../examples/tasks/tasks.js'
import MarkdownEditor from '../src/MarkdownEditor.vue'
import type { MarkdownEditorHandle } from '../src/useMarkdownEditor.js'
import { paste, tiptapOf } from './component/fixture.js'

const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

const make = async (
  source: string,
  options: EditorConfig<Task> = {},
  singleLine = false
) => {
  const config = createEditorConfig<Task>({
    references: {
      codec: taskCodec,
      label: task => `Task ${task.number}`,
      editText: task => `@${task.number}`
    },
    ...options
  })

  const wrapper = mount(MarkdownEditor<Task>, {
    attachTo: document.body,
    props: { modelValue: source, config, singleLine, placeholder: 'Tasks' }
  })

  wrappers.push(wrapper)
  await nextTick()
  const handle = (wrapper.vm as unknown as MarkdownEditorHandle<Task>).editor
  return { wrapper, editor: tiptapOf(handle.element), handle }
}

it('supports plain text without configuring a reference codec or runtime', async () => {
  const wrapper = mount(MarkdownEditor, { attachTo: document.body })
  wrappers.push(wrapper)
  await nextTick()

  const handle = (wrapper.vm as unknown as MarkdownEditorHandle).editor
  expect(handle.element).toBeInstanceOf(HTMLElement)
  handle.insert('hello')
  expect(handle.snapshot.document.source).toBe('hello')
})

it('requires a remount when switching from an owned editor to an external editor', async () => {
  const { handle } = await make('external')
  const errors: unknown[] = []
  const wrapper = mount(MarkdownEditor<Task>, {
    attachTo: document.body,
    global: { config: { errorHandler: error => errors.push(error) } }
  })

  wrappers.push(wrapper)
  await wrapper.setProps({ editor: handle })
  expect(errors).toContainEqual(
    new Error('Remount MarkdownEditor to change editor ownership')
  )
  expect(handle.snapshot.document.source).toBe('external')
})

it.each(['text', 'paste', 'line break'])(
  'replaces AllSelection through %s',
  async route => {
    const { editor, handle } = await make('abc [[task:17]]')
    editor.commands.selectAll()
    expect(handle.snapshot.selection).toEqual(selection.range(0, 5))

    if (route === 'paste') {
      expect(paste(editor.view.dom, 'x').defaultPrevented).toBe(true)
    } else if (route === 'line break') {
      handle.insertLineBreak()
    } else {
      handle.insert('x')
    }

    expect(handle.snapshot.document.source).toBe(
      route === 'line break' ? '\n' : 'x'
    )
    undo(editor.state, editor.view.dispatch)
    expect(handle.snapshot.document.source).toBe('abc [[task:17]]')
  }
)

it('rejects a stale slot callback while a new menu is visible', async () => {
  let confirm!: (index: number) => boolean
  const wrapper = mount(MarkdownEditor<never>, {
    attachTo: document.body,
    props: {
      modelValue: 'x',
      config: createEditorConfig({
        suggestions: {
          query: ({ selection }) => ({
            range: selection,
            items: [{ label: 'pick', parts: [{ type: 'text', text: '!' }] }]
          })
        }
      })
    },
    slots: {
      suggestions(props: { confirm: typeof confirm }) {
        confirm = props.confirm
        return ''
      }
    }
  })
  wrappers.push(wrapper)
  await nextTick()

  const handle = (wrapper.vm as unknown as MarkdownEditorHandle).editor
  const editor = tiptapOf(handle.element)
  await nextTick()
  editor.view.focus()
  handle.setSelection(selection.range(0, 0))
  await nextTick()
  expect(editor.isFocused).toBe(true)
  expect(wrapper.get('[aria-live]').text()).toBe('pick')
  const stale = confirm
  handle.setSelection(selection.range(1, 1))
  await nextTick()

  expect(stale(0)).toBe(false)
  expect(handle.snapshot.document.source).toBe('x')
  expect(confirm(0)).toBe(true)
  expect(handle.snapshot.document.source).toBe('x!')
})

it('ignores late suggestions even after restoring the original selection', async () => {
  const requests: {
    signal: AbortSignal
    resolve: (result: SuggestionResult<Task>) => void
  }[] = []

  const { editor, handle, wrapper } = await make('@2', {
    suggestions: {
      query: ({ signal }) =>
        new Promise(resolve => requests.push({ signal, resolve }))
    }
  })
  const result: SuggestionResult<Task> = {
    range: { from: 0, to: 2 },
    items: [
      { label: 'Task 28', parts: [{ type: 'reference', reference: tasks[1] }] }
    ]
  }

  editor.view.focus()
  handle.setSelection(selection.range(2, 2))
  const previous = requests.at(-1)!
  handle.setSelection(selection.range(0, 0))
  handle.setSelection(selection.range(2, 2))
  expect(previous.signal.aborted).toBe(true)

  previous.resolve(result)
  await Promise.resolve()
  await nextTick()
  expect(wrapper.find('[role="option"]').exists()).toBe(false)

  requests.at(-1)!.resolve(result)
  await Promise.resolve()
  await nextTick()
  const option = wrapper.get('[role="option"]')
  expect(editor.view.dom.getAttribute('aria-activedescendant')).toBe(
    option.attributes('id')
  )
  expect(wrapper.get('[aria-live]').text()).toBe('Task 28')

  await option.trigger('click')
  expect(handle.snapshot.document.source).toBe('[[task:28]]')
})

it.each(['composition', 'readonly', 'blur', 'document', 'unmount'])(
  'cancels the active lookup on %s',
  async reason => {
    let active: AbortSignal | undefined
    const { editor, wrapper } = await make('query', {
      suggestions: {
        query({ signal }) {
          active = signal
          return undefined
        }
      }
    })
    editor.view.focus()
    const signal = active
    expect(signal?.aborted).toBe(false)

    switch (reason) {
      case 'composition':
        editor.view.dom.dispatchEvent(
          new CompositionEvent('compositionstart', { bubbles: true })
        )
        break
      case 'readonly':
        await wrapper.setProps({ readonly: true })
        break
      case 'blur':
        editor.view.dom.blur()
        break
      case 'document':
        await wrapper.setProps({ documentKey: 'another' })
        break
      case 'unmount':
        wrappers.splice(wrappers.indexOf(wrapper), 1)
        wrapper.unmount()
        break
    }

    expect(signal?.aborted).toBe(true)
  }
)

it.each(['outside', 'inside', 'switch', 'readonly'])(
  'binds async paste to its target across %s changes',
  async reason => {
    const pending = Promise.withResolvers<string>()
    let signal: AbortSignal | undefined
    const { editor, handle, wrapper } = await make('abcde', {
      clipboard: {
        paste({ signal: current }) {
          signal = current
          return pending.promise
        }
      }
    })

    handle.setSelection(selection.range(1, 4))
    paste(editor.view.dom, 'text')

    if (reason === 'switch') {
      await wrapper.setProps({ documentKey: 'another' })
    } else if (reason === 'readonly') {
      await wrapper.setProps({ readonly: true })
    } else {
      const position = reason === 'inside' ? 2 : 0
      handle.replace(selection.cursor(position), '!')
    }

    expect(signal?.aborted).toBe(reason !== 'outside')
    const before = handle.snapshot.document.source
    pending.resolve('replacement')
    await nextTick()
    expect(handle.snapshot.document.source).toBe(
      reason === 'outside' ? '!areplacemente' : before
    )
  }
)

describe('arbitrary reference payloads', () => {
  it('distinguishes opaque references by their saved values across external edits and undo', async () => {
    class Item {
      readonly #id: string

      constructor(id: string) {
        this.#id = id
        Object.freeze(this)
      }

      get id() {
        return this.#id
      }
    }

    const wrapper = mount(MarkdownEditor<Item>, {
      attachTo: document.body,
      props: {
        modelValue: 'one',
        documentKey: 'draft',
        config: createEditorConfig<Item>({
          references: {
            codec: {
              scan: source => [
                { from: 0, to: source.length, reference: new Item(source) }
              ],
              encode: item => item.id
            },
            label: item => item.id
          }
        })
      }
    })

    wrappers.push(wrapper)
    await nextTick()
    const handle = (wrapper.vm as unknown as MarkdownEditorHandle<Item>).editor
    const editor = tiptapOf(handle.element)
    await wrapper.setProps({ modelValue: 'two' })
    expect(handle.snapshot.document.source).toBe('two')
    expect(editor.view.dom.textContent).toBe('two')
    undo(editor.state, editor.view.dispatch)
    expect(handle.snapshot.document.source).toBe('one')
    redo(editor.state, editor.view.dispatch)
    expect(handle.snapshot.document.source).toBe('two')
  })

  it('round-trips a numeric task reference without traQ fields and preserves authored notation', async () => {
    const { editor, wrapper, handle } = await make('😀 [[task:017]]')
    expect(editor.view.dom.textContent).toBe('😀 Task 17')
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    editor.commands.insertContent('!')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      '😀 [[task:017]]!'
    ])

    expect(handle.snapshot.document.projectedText).toBe('😀 \uFFFC!')
  })

  it('reopens authored text separately from its label and restores the atom through Undo', async () => {
    const { editor, wrapper } = await make('[[task:17]]')
    editor.commands.setTextSelection(2)

    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Backspace',
        bubbles: true,
        cancelable: true
      })
    )

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['@17'])
    expect(editor.view.dom.querySelector('.reference-token')).toBeNull()
    undo(editor.state, editor.view.dispatch)

    expect(editor.view.dom.querySelector('.reference-token')?.textContent).toBe(
      'Task 17'
    )
  })

  it('exposes projected UTF-16 insertion coordinates and a separate stored value', async () => {
    const { handle, wrapper } = await make('😀 [[task:17]] tail')
    const range = selection.range(5, 9)
    handle.setSelection(range)
    expect(handle.snapshot.selection).toEqual(range)
    expect(handle.snapshot.document).toMatchObject({
      projectedText: '😀 \uFFFC tail',
      source: '😀 [[task:17]] tail'
    })
    expect(() => handle.setSelection(selection.range(1, 2))).toThrow(RangeError)
    expect(() => handle.replace({ from: 0, to: 10 }, 'x')).toThrow(RangeError)

    handle.replace(range, { type: 'reference', reference: tasks[1] })

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      '😀 [[task:17]] [[task:28]]'
    ])

    expect(handle.snapshot.document.projectedText).toBe('😀 \uFFFC \uFFFC')
  })

  it('copies plain display text by default and consumes an explicit host clipboard codec', async () => {
    const data = { getData: vi.fn(() => ''), setData: vi.fn() }
    const { editor } = await make('[[task:17]]')
    editor.commands.selectAll()
    const copy = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(copy, 'clipboardData', { value: data })
    editor.view.dom.dispatchEvent(copy)
    expect(data.setData).toHaveBeenCalledWith('text/plain', 'Task 17')

    const parts: InsertionPart<Task>[] = [
      { type: 'reference', reference: tasks[1] }
    ]

    const read = vi.fn(() => parts)
    const second = await make('', { clipboard: { paste: read } })
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: data })
    second.editor.view.dom.dispatchEvent(paste)
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ data }))

    expect(second.wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      '[[task:28]]'
    ])
  })

  it('keeps single-line policy independent of the host reference type', async () => {
    const { editor, wrapper } = await make('', {}, true)
    editor.commands.insertContent('hello')

    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true
      })
    )

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['hello'])
    expect(editor.view.dom.getAttribute('aria-multiline')).toBe('false')
  })

  it.each(['text', 'completion', 'plain paste', 'structured paste', 'drop'])(
    'applies single-line normalization to %s insertion',
    async route => {
      const parts: InsertionPart<Task>[] = [{ type: 'text', text: 'a\r\nb\nc' }]

      const { editor, wrapper, handle } = await make(
        '',
        {
          suggestions: {
            query: () => ({
              range: { from: 0, to: 0 },
              items: [{ label: 'text', parts }]
            })
          },
          clipboard: {
            paste: () =>
              route === 'structured paste' || route === 'drop'
                ? parts
                : undefined
          }
        },
        true
      )

      if (route === 'text') {
        handle.insert('a\r\nb\nc')
      } else if (route === 'completion') {
        editor.view.focus()
        await nextTick()
        await wrapper.get('[role="option"]').trigger('click')
      } else {
        const event = new Event(route === 'drop' ? 'drop' : 'paste', {
          bubbles: true,
          cancelable: true
        })

        const data = {
          getData: () => 'a\r\nb\nc',
          types: ['text/plain'],
          files: []
        }

        Object.defineProperty(
          event,
          route === 'drop' ? 'dataTransfer' : 'clipboardData',
          { value: data }
        )

        if (route === 'drop') {
          vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({
            pos: 1,
            inside: -1
          })
        }

        editor.view.dom.dispatchEvent(event)
      }

      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['a b c'])
    }
  )

  it.each(['', 'literal'])(
    'normalizes a reference to %j with a reversible transaction',
    async text => {
      const { editor, wrapper } = await make('[[task:17]]', {
        references: {
          codec: taskCodec,
          label: task => `Task ${task.number}`,
          normalize: parts =>
            parts.some(part => part.type === 'text' && part.text.includes('!'))
              ? parts.flatMap((part, index) =>
                  part.type === 'reference' ? [{ index, text }] : []
                )
              : []
        }
      })

      editor.commands.insertContentAt(2, '!')
      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([text + '!'])
      expect(editor.view.dom.querySelector('.reference-token')).toBeNull()
      expect(undo(editor.state, editor.view.dispatch)).toBe(true)
      expect(editor.view.dom.textContent).toBe('Task 17')
    }
  )
})
