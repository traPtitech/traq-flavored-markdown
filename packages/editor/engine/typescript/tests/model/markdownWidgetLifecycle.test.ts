import { expect, it, vi } from 'vitest'

import { markdownPreviewKey } from '../../src/internal/markdown/previewState.js'
import { refreshMarkdown } from '../../src/internal/markdown/services.js'
import { markdownServices } from '../helpers/markdown.js'
import {
  createInputEditor,
  installInputEditorFixture
} from './markdownFixture.js'
import { configure, create } from './previewFixture.js'

installInputEditorFixture()

it('disposes each host of a shared preview on reveal, disable and teardown', () => {
  const mount = vi.fn((host: HTMLElement) => {
    host.textContent = 'stamp'
    return { dispose: vi.fn() }
  })
  const result = { key: 'stamp', mount }
  const editor = createInputEditor(':x: :x: tail', {
    markdown: { ...markdownServices, render: () => result }
  })
  editor.commands.setTextSelection(13)
  configure(editor, { enabled: true, focused: true })
  expect(mount).toHaveBeenCalledTimes(2)
  const [first, second] = mount.mock.results.map(result => result.value)

  editor.commands.setTextSelection(6)
  expect(second.dispose).toHaveBeenCalledOnce()
  expect(first.dispose).not.toHaveBeenCalled()

  configure(editor, { enabled: false })
  expect(first.dispose).toHaveBeenCalledOnce()
  configure(editor, { enabled: true, focused: false })
  expect(mount).toHaveBeenCalledTimes(4)
  editor.destroy()

  for (const result of mount.mock.results) {
    expect(result.value.dispose).toHaveBeenCalledOnce()
  }
})

it('reuses a mounted preview only when the renderer guarantees equivalent effects', () => {
  let key: string | undefined = 'static'
  const mount = vi.fn((host: HTMLElement) => {
    host.textContent = 'same text'
    return { dispose: vi.fn() }
  })
  const render = () => (key === undefined ? { mount } : { key, mount })
  const editor = createInputEditor(':x: tail', {
    markdown: { ...markdownServices, render }
  })
  const refresh = () =>
    editor.view.dispatch(refreshMarkdown.set(editor.state.tr, true))

  configure(editor, { enabled: true })
  refresh()
  expect(mount).toHaveBeenCalledOnce()
  key = 'animated'
  refresh()
  expect(mount).toHaveBeenCalledTimes(2)
  expect(mount.mock.results[0]?.value.dispose).toHaveBeenCalledOnce()

  key = undefined
  refresh()
  editor.commands.setTextSelection(7)
  configure(editor, { composing: true })
  configure(editor, { composing: false })
  expect(mount).toHaveBeenCalledTimes(3)
  refresh()
  expect(mount).toHaveBeenCalledTimes(4)
})

it('reports disposal errors without interrupting the editor update', () => {
  const error = new Error('cleanup failed')
  const reportError = vi.fn()
  const render = () => ({
    mount: () => ({
      dispose() {
        throw error
      }
    })
  })
  const editor = createInputEditor(':x: tail', {
    markdown: { ...markdownServices, render, reportError }
  })

  configure(editor, { enabled: true })
  configure(editor, { enabled: false })
  expect(reportError).toHaveBeenCalledExactlyOnceWith(error)
  expect(editor.view.dom.querySelector('.markdown-input-hidden')).toBeNull()
})

it('defers failed mounts during composition and ignores superseded widgets', async () => {
  const failure = new Error('unavailable')
  const reportError = vi.fn()
  let ready = false
  const render = () => ({
    key: ready ? 'ready' : 'unavailable',
    mount(host: HTMLElement) {
      if (!ready) throw failure
      host.textContent = 'ready'
      return { dispose: vi.fn() }
    }
  })
  const editor = createInputEditor(':x: tail', {
    markdown: { ...markdownServices, render, reportError }
  })
  const widget = () => editor.view.dom.querySelector('.markdown-input-rendered')
  editor.commands.setTextSelection(9)
  configure(editor, { enabled: true })
  configure(editor, { composing: true })
  await Promise.resolve()
  expect(widget()?.textContent).toBe(':x:')

  configure(editor, { composing: false })
  await Promise.resolve()
  expect(widget()).toBeNull()
  expect(reportError).toHaveBeenCalledExactlyOnceWith(failure)

  editor.view.dispatch(refreshMarkdown.set(editor.state.tr, true))
  ready = true
  editor.view.dispatch(refreshMarkdown.set(editor.state.tr, true))
  await Promise.resolve()
  expect(widget()?.textContent).toBe('ready')
})

it('shows a nested preview only while the enclosing source is open', () => {
  const editor = create('![![x](b)](a)![y](c)')
  configure(editor, { enabled: true, focused: true })

  const destinations = () =>
    [...editor.view.dom.querySelectorAll('.markdown-input-rendered a')].map(
      link => link.getAttribute('href')
    )

  expect(destinations()).toEqual(['a', 'c'])

  editor.commands.setTextSelection(2)
  expect(destinations()).toEqual(['b', 'c'])

  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  expect(destinations()).toEqual(['a', 'c'])
})

it('keeps widget identity independent of another document environment', () => {
  const text = '![a][ref]\n\n[ref]: https://example.com/a\n\ntail'
  const editor = create(text)
  configure(editor, { enabled: true })
  editor.commands.setTextSelection(text.length + 1)
  const widget = editor.view.dom.querySelector('.markdown-input-rendered')
  expect(widget).not.toBeNull()

  const other = create('![a][ref]\n\n[ref]: https://example.com/b')
  configure(other, { enabled: true })
  editor.commands.insertContent('!')

  expect(editor.view.dom.querySelector('.markdown-input-rendered')).toBe(widget)
})

it.each([
  { name: 'readonly', editable: false },
  { name: 'composition', composing: true },
  { name: 'Shift', shiftKey: true },
  { name: 'Control', ctrlKey: true },
  { name: 'Meta', metaKey: true },
  { name: 'Alt', altKey: true }
])('preserves selection for a $name widget click', options => {
  const editor = create(':x: tail')
  configure(editor, { enabled: true })
  editor.commands.setTextSelection(8)
  const widget = editor.view.dom.querySelector('.markdown-input-rendered')
  expect(widget).not.toBeNull()

  if (typeof options.editable === 'boolean') {
    editor.setEditable(options.editable)
  }

  if ('composing' in options) {
    configure(editor, { composing: options.composing })
  }

  const selection = editor.state.selection
  const revealed = markdownPreviewKey.getState(editor.state)?.revealed

  widget?.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 1,
      ...options
    })
  )

  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(markdownPreviewKey.getState(editor.state)?.revealed).toEqual(revealed)
})

it('reveals a widget through the shared pointer handler', () => {
  const editor = create(':x: tail')
  configure(editor, { enabled: true, focused: true })
  editor.commands.setTextSelection(8)
  const widget = editor.view.dom.querySelector('.markdown-input-rendered')
  expect(widget).not.toBeNull()

  widget?.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 1
    })
  )

  expect(editor.state.selection.head).toBe(4)

  expect(markdownPreviewKey.getState(editor.state)?.revealed).toEqual([
    { from: 0, to: 3 }
  ])
})
