import { Editor as TiptapEditor } from '@tiptap/core'
import { expect, it, onTestFinished, vi } from 'vitest'

import {
  type EditorSuggestions,
  type SuggestionConfirmation,
  createEditor,
  createKeymap,
  createSuggestions,
  selection
} from '../../src/index.js'

const query = () => ({
  range: { from: 0, to: 1 },
  items: ['cat', 'dog', 'fox'].map(label => ({
    label,
    parts: [{ type: 'text' as const, text: label }]
  }))
})

function mounted(provider: EditorSuggestions<never> = { query }) {
  const onError = vi.fn()
  const app = vi.fn(() => true)
  const editor = createEditor({
    document: { key: 'draft', source: '@' },
    config: { suggestions: createSuggestions(provider), keymap: app },
    onError
  })
  const host = document.createElement('div')
  document.body.append(host)
  editor.mount(host)
  const element = editor.element!
  element.focus()

  onTestFinished(() => {
    editor.dispose()
    host.remove()
  })

  function key(key: string, shiftKey = false) {
    const event = new KeyboardEvent('keydown', {
      key,
      shiftKey,
      bubbles: true,
      cancelable: true
    })

    element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  }

  return { editor, suggestions: editor.suggestions, key, app, onError }
}

it('releases the editor even when a menu listener throws during disposal', () => {
  const { editor, suggestions } = mounted()
  const destroy = vi.spyOn(TiptapEditor.prototype, 'destroy')
  onTestFinished(() => destroy.mockRestore())

  suggestions.subscribe(() => {
    throw new Error('menu cleanup failed')
  })

  expect(() => editor.dispose()).toThrow('menu cleanup failed')
  expect(editor.disposed).toBe(true)
  expect(editor.element).toBeUndefined()
  editor.dispose()
  expect(destroy).toHaveBeenCalledTimes(1)
})

it('moves the highlight independently of the draft and confirms only a live query', () => {
  const { editor, suggestions } = mounted()
  const original = editor.snapshot
  const stale = suggestions.menu!

  expect(suggestions.previous()).toBe(true)
  expect(suggestions.menu?.activeIndex).toBe(2)
  expect(suggestions.next()).toBe(true)
  expect(suggestions.menu?.activeIndex).toBe(0)
  expect(suggestions.activate(1)).toBe(true)
  expect(suggestions.activate(-1)).toBe(false)
  expect(suggestions.confirm(3)).toBe(false)
  expect(suggestions.menu?.activeIndex).toBe(1)
  expect(editor.snapshot).toBe(original)
  expect(editor.undo()).toBe(false)

  expect(suggestions.close()).toBe(true)
  expect(suggestions.confirm()).toBe(false)
  suggestions.update()
  expect(stale.confirm(1)).toBe(false)
  expect(suggestions.menu?.confirm(2)).toBe(true)
  expect(editor.snapshot.document.source).toBe('fox')
  expect(suggestions.menu).toBeUndefined()
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('@')
  expect(editor.undo()).toBe(false)
})

it('cycles with Tab and arrow keys and reserves Enter for confirmation', () => {
  const { editor, suggestions, key, app } = mounted()

  key('Tab')
  expect(suggestions.menu?.activeIndex).toBe(1)
  key('ArrowUp')
  key('Tab', true)
  expect(suggestions.menu?.activeIndex).toBe(2)
  key('ArrowDown')
  expect(suggestions.menu?.activeIndex).toBe(0)
  key('Escape')
  expect(suggestions.menu).toBeUndefined()
  expect(editor.snapshot.document.source).toBe('@')

  suggestions.update()
  key('ArrowDown')
  key('Enter')
  expect(editor.snapshot.document.source).toBe('dog')
  expect(app).not.toHaveBeenCalled()
})

it('replaces menu bindings and groups custom confirmation edits into one Undo', () => {
  class Provider {
    #suffix = '!'
    query = query
    keymap = createKeymap({
      Tab: (_event, editor) => editor.suggestions.confirm()
    })

    onConfirm({ edit, index, item, range }: SuggestionConfirmation<never>) {
      edit.replace(range, item.parts)
      edit.insert(this.#suffix.repeat(index))
      edit.setSelection(selection.cursor(1))
    }
  }

  const { editor, suggestions, key, app } = mounted(new Provider())
  const listener = vi.fn()
  editor.onChange(listener)
  key('Enter')
  expect(app).toHaveBeenCalledOnce()
  expect(editor.snapshot.document.source).toBe('@')
  suggestions.activate(2)
  key('Tab')
  expect(editor.snapshot.document.source).toBe('fox!!')
  expect(editor.snapshot.selection).toEqual(selection.cursor(1))
  expect(listener).toHaveBeenCalledOnce()
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('@')
  expect(editor.undo()).toBe(false)
})

it('preserves the query text when the default candidate has no content', () => {
  const { editor, suggestions } = mounted({
    query: () => ({
      range: { from: 0, to: 1 },
      items: [{ label: 'empty', parts: [] }]
    })
  })

  expect(suggestions.confirm()).toBe(false)
  expect(suggestions.menu).toBeUndefined()
  expect(editor.snapshot.document.source).toBe('@')
  expect(editor.undo()).toBe(false)
})

it('discards a failed confirmation and reports it without inserting a newline', () => {
  const cause = new Error('confirmation failed')
  const { editor, key, suggestions, onError, app } = mounted({
    query,
    onConfirm({ edit }) {
      edit.insert('discard')
      throw cause
    }
  })

  key('Enter')
  expect(onError).toHaveBeenCalledExactlyOnceWith({
    operation: 'suggestions',
    documentKey: 'draft',
    cause
  })
  expect(suggestions.menu).toBeUndefined()
  expect(editor.snapshot.document.source).toBe('@')
  expect(editor.undo()).toBe(false)
  expect(app).not.toHaveBeenCalled()
})

it.each([false, true])(
  'reports a failed confirmation only while the edit is current (superseded: %s)',
  async superseded => {
    const gate = Promise.withResolvers<void>()
    const cause = new Error('confirmation failed')
    const { editor, suggestions, onError } = mounted({
      query,
      onConfirm({ edit, range, item }) {
        edit.replace(range, item.parts)
        return gate.promise
      }
    })

    expect(suggestions.confirm()).toBe(true)
    if (superseded) editor.setSelection(selection.cursor(1))

    gate.reject(cause)
    await new Promise(resolve => setTimeout(resolve, 0))

    if (superseded) {
      expect(onError).not.toHaveBeenCalled()
    } else {
      expect(onError).toHaveBeenCalledExactlyOnceWith({
        operation: 'suggestions',
        documentKey: 'draft',
        cause
      })
    }

    expect(editor.snapshot.document.source).toBe('@')
    expect(editor.undo()).toBe(false)
  }
)

it('cancels a pending confirmation when reopening the same key', async () => {
  const gate = Promise.withResolvers<void>()
  let signal!: AbortSignal
  const { editor, suggestions, onError } = mounted({
    query,
    async onConfirm({ edit, range, item }) {
      signal = edit.signal
      edit.replace(range, item.parts)
      await gate.promise
      throw new Error('stale')
    }
  })

  expect(suggestions.confirm()).toBe(true)
  expect(editor.snapshot.document.source).toBe('@')
  editor.openDocument({ key: 'draft', source: '@' })
  expect(signal.aborted).toBe(true)
  gate.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(onError).not.toHaveBeenCalled()
  expect(editor.snapshot.document.source).toBe('@')
  expect(editor.undo()).toBe(false)
})

it('rechecks the document after a subscriber closes the menu by opening another draft', () => {
  const { editor, suggestions } = mounted()
  suggestions.subscribe(menu => {
    if (!menu) editor.openDocument({ key: 'draft', source: '@' })
  })

  expect(suggestions.confirm()).toBe(false)
  expect(editor.snapshot.document.source).toBe('@')
})
