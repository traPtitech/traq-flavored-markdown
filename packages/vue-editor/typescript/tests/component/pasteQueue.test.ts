import { redo } from '@tiptap/pm/history'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import {
  embedded,
  getEditor,
  installMarkdownEditorFixture,
  makeInput,
  paste,
  press
} from './fixture.js'

installMarkdownEditorFixture()

describe('paste reservations', () => {
  async function setup() {
    const first = Promise.withResolvers<string>()
    const second = Promise.withResolvers<string>()
    const signals: AbortSignal[] = []
    const wrapper = await makeInput({
      source: 'X',
      config: {
        clipboard: {
          preparePaste(event, signal) {
            signals.push(signal)
            const text = event.clipboardData?.getData('text/plain')
            return {
              type: 'text',
              text:
                text === 'A'
                  ? first.promise
                  : text === 'B'
                    ? second.promise
                    : (text ?? '')
            }
          }
        }
      }
    })
    const editor = getEditor(wrapper)
    const handle = wrapper.vm

    return {
      wrapper,
      editor,
      handle,
      first,
      second,
      signals,
      send: (text: string) => paste(editor.view.dom, text),
      read: () => handle.getSnapshot().value
    }
  }

  it.each(['first', 'second', 'sync'])(
    'preserves request order with %s ready first',
    async order => {
      const { send, read, first, second, handle } = await setup()
      send('A')
      send(order === 'sync' ? 'b' : 'B')
      handle.insertText('t', { focus: false })

      if (order === 'second') {
        second.resolve('b')
        await nextTick()
        expect(read()).toBe('tX')
      }

      first.resolve('a')
      await nextTick()
      second.resolve('b')
      await nextTick()

      expect(read()).toBe('abtX')
      expect(handle.getSelection()).toEqual({ from: 3, to: 3 })
    }
  )

  it('releases the next paste after an error and leaves other targets independent', async () => {
    const { send, read, first, second, handle, wrapper } = await setup()
    send('A')
    send('B')
    handle.setSelection({ from: 1, to: 1 })
    send('c')
    expect(read()).toBe('Xc')
    second.resolve('b')
    first.reject(new Error('conversion failed'))
    await expect(first.promise).rejects.toThrow('conversion failed')
    await nextTick()
    expect(read()).toBe('bXc')
    expect(wrapper.emitted('error')).toHaveLength(1)
  })

  it('moves blocked and ready requests together when an independent paste shifts their caret', async () => {
    const { send, read, first, second, handle } = await setup()
    handle.setSelection({ from: 1, to: 1 })
    send('A')
    handle.setSelection({ from: 0, to: 0 })
    send('B')
    handle.setSelection({ from: 1, to: 1 })
    send('c')

    second.resolve('b')
    await nextTick()
    expect(read()).toBe('bX')

    first.resolve('a')
    await nextTick()
    expect(read()).toBe('bXac')
  })

  it('holds ready pastes during composition and commits them in order once it settles', async () => {
    const { send, read, first, second, editor } = await setup()
    send('A')
    send('B')
    const dom = editor.view.dom
    dom.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true })
    )

    second.resolve('b')
    first.resolve('a')
    await nextTick()
    expect(read()).toBe('X')

    dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await vi.waitFor(() => expect(read()).toBe('abX'))
  })

  it('keeps a queued reference after the earlier paste without moving subsequent typing', async () => {
    const pending = Promise.withResolvers<string>()
    const wrapper = await makeInput({
      source: 'X',
      config: {
        clipboard: {
          read: data =>
            data.getData('text/plain') === 'reference'
              ? [
                  {
                    type: 'reference',
                    reference: { key: 'stable-key', label: '@alice' }
                  }
                ]
              : undefined,
          preparePaste: () => ({ type: 'text', text: pending.promise })
        }
      }
    })
    const editor = getEditor(wrapper)
    const handle = wrapper.vm

    paste(editor.view.dom, 'A')
    paste(editor.view.dom, 'reference')
    handle.insertText('t', { focus: false })
    pending.resolve('a')
    await nextTick()

    expect(handle.getSnapshot().value).toBe('a' + embedded + 'tX')
    expect(handle.getSelection()).toEqual({ from: 3, to: 3 })
  })

  it('keeps a later pending paste ahead of a completed predecessor in the undo order', async () => {
    const { send, read, first, second, editor, signals } = await setup()
    send('A')
    send('B')
    first.resolve('a')
    await nextTick()

    const undo = new InputEvent('beforeinput', {
      inputType: 'historyUndo',
      bubbles: true,
      cancelable: true
    })
    editor.view.dom.dispatchEvent(undo)
    expect(undo.defaultPrevented).toBe(true)
    expect(signals[1]?.aborted).toBe(true)
    second.resolve('b')
    await nextTick()
    expect(read()).toBe('aX')
  })

  it('lets the latest pending replacement own the selected range', async () => {
    const { send, read, first, second, handle, signals } = await setup()
    handle.setSelection({ from: 0, to: 1 })
    send('A')
    send('B')
    expect(signals[0]?.aborted).toBe(true)
    first.resolve('a')
    second.resolve('b')
    await nextTick()
    expect(read()).toBe('b')
  })

  it('undoes later typing before cancelling the most recent pending paste', async () => {
    const { send, read, first, second, editor, handle, signals, wrapper } =
      await setup()
    send('A')
    send('B')
    handle.insertText('t', { focus: false })

    const undoKey = () => press(wrapper, 'z', { ctrlKey: true })
    undoKey()
    expect(read()).toBe('X')
    expect(signals[1]?.aborted).toBe(false)
    undoKey()
    expect(signals[1]?.aborted).toBe(true)
    first.resolve('a')
    second.resolve('b')
    await nextTick()
    expect(read()).toBe('aX')
    undoKey()
    expect(read()).toBe('X')
    redo(editor.state, editor.view.dispatch)
    expect(read()).toBe('aX')
  })
})
