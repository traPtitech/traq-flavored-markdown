import { afterEach, describe, expect, it, vi } from 'vitest'

import { type EditorClipboard, createClipboard } from '../../src/clipboard.js'
import { createEditor } from '../../src/createEditor.js'
import type { Editor } from '../../src/lifecycle.js'
import { selection } from '../../src/selection.js'
import {
  type TestReference,
  encodeReference,
  referenceCodec
} from '../helpers/references.js'

const embedded = encodeReference({ key: 'stable-key', label: '@alice' })
const mounted = new Set<Editor<TestReference>>()

function makeInput(
  source: string,
  clipboard: EditorClipboard<TestReference>,
  onError = vi.fn(),
  codec = referenceCodec
) {
  const editor = createEditor<TestReference>({
    document: { source },
    onError,
    config: {
      clipboard,
      references: { codec, label: reference => reference.label }
    }
  })

  editor.mount(document.createElement('div'))
  mounted.add(editor)
  return editor
}

afterEach(() => {
  for (const editor of mounted) editor.dispose()
  mounted.clear()
})

function paste(element: HTMLElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: () => text, files: [] }
  })

  element.dispatchEvent(event)
  return event
}

describe('paste reservations', () => {
  function setup() {
    const first = Promise.withResolvers<string>()
    const second = Promise.withResolvers<string>()
    const signals: AbortSignal[] = []
    const onError = vi.fn()
    const editor = makeInput(
      'X',
      createClipboard({
        paste({ text, signal }) {
          signals.push(signal)
          if (text === 'A') return first.promise
          if (text === 'B') return second.promise
          return undefined
        }
      }),
      onError
    )

    return {
      onError,
      editor,
      first,
      second,
      signals,
      send: (text: string) => paste(editor.element!, text),
      read: () => editor.snapshot.document.source
    }
  }

  it('discards pending results and errors when reopening identical source', async () => {
    const { editor, send, first, second, signals, read, onError } = setup()
    send('A')
    send('B')
    editor.openDocument({ source: 'X' })
    expect(signals.map(signal => signal.aborted)).toEqual([true, true])

    first.resolve('stale')
    second.reject(new Error('stale'))
    await Promise.resolve()
    expect(read()).toBe('X')
    expect(onError).not.toHaveBeenCalled()
    expect(editor.undo()).toBe(false)
  })

  it.each(['first', 'second', 'sync'])(
    'preserves request order with %s ready first',
    async order => {
      const { send, read, first, second, editor } = setup()
      send('A')
      send(order === 'sync' ? 'b' : 'B')
      editor.insert('t')

      if (order === 'second') {
        second.resolve('b')
        await Promise.resolve()
        expect(read()).toBe('tX')
      }

      first.resolve('a')
      await Promise.resolve()
      second.resolve('b')
      await Promise.resolve()

      expect(read()).toBe('abtX')
      expect(editor.snapshot.selection).toEqual(selection.cursor(3))
    }
  )

  it('releases the next paste after an error and leaves other targets independent', async () => {
    const { send, read, first, second, editor, onError } = setup()
    send('A')
    send('B')
    editor.setSelection(selection.cursor(1))
    send('c')
    expect(read()).toBe('Xc')
    second.resolve('b')
    first.reject(new Error('conversion failed'))
    await expect(first.promise).rejects.toThrow('conversion failed')
    await Promise.resolve()
    expect(read()).toBe('bXc')
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('moves blocked and ready requests together when an independent paste shifts their caret', async () => {
    const { send, read, first, second, editor } = setup()
    editor.setSelection(selection.cursor(1))
    send('A')
    editor.setSelection(selection.cursor(0))
    send('B')
    editor.setSelection(selection.cursor(1))
    send('c')

    second.resolve('b')
    await Promise.resolve()
    expect(read()).toBe('bX')

    first.resolve('a')
    await Promise.resolve()
    expect(read()).toBe('bXac')
  })

  it('invalidates a concurrent async edit at paste commit and reports the change origin', async () => {
    const { send, read, first, editor } = setup()
    const changes = vi.fn()
    editor.onChange(changes)
    const finish = Promise.withResolvers<void>()
    const edit = editor.editAsync(async draft => {
      draft.insert('stale')
      await finish.promise
      expect(draft.signal.aborted).toBe(true)
    })

    send('A')
    expect(changes).not.toHaveBeenCalled()
    first.resolve('a')
    await first.promise
    expect(changes).toHaveBeenCalledTimes(1)
    expect(changes).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'paste' })
    )
    finish.resolve()
    expect(await edit).toBe(false)
    expect(read()).toBe('aX')
  })

  it.each([
    'readonly',
    'selection',
    'composition',
    'document',
    'temporary readonly'
  ])('discards a stale paste during reference encoding (%s)', change => {
    const onError = vi.fn()
    const reference = { key: 'stable-key', label: '@alice' }
    const editor = makeInput(
      'abc',
      createClipboard({ paste: () => [{ type: 'reference', reference }] }),
      onError,
      {
        ...referenceCodec,
        encode(value) {
          switch (change) {
            case 'readonly':
              editor.setReadonly(true)
              break
            case 'temporary readonly':
              editor.setReadonly(true)
              editor.setReadonly(false)
              break
            case 'selection':
              editor.setSelection(selection.cursor(3))
              break
            case 'composition':
              editor.element!.dispatchEvent(
                new CompositionEvent('compositionstart', { bubbles: true })
              )

              break
            case 'document':
              editor.openDocument({ key: 'new', source: 'abc' })
              break
          }

          return encodeReference(value)
        }
      }
    )

    paste(editor.element!, 'reference')
    expect(editor.snapshot.document.source).toBe('abc')
    expect(editor.snapshot.selection).toEqual(
      selection.cursor(change === 'selection' ? 3 : 0)
    )

    expect(onError).not.toHaveBeenCalled()
    expect(editor.undo()).toBe(false)
  })

  it('keeps a later selection at its own target when the paste moves it', async () => {
    const { send, read, first, editor } = setup()
    send('A')
    editor.setSelection(selection.range(1, 0))
    first.resolve('a')
    await first.promise
    expect(read()).toBe('aX')
    expect(editor.snapshot.selection).toEqual(selection.range(2, 1))
  })

  it('holds ready pastes during composition and commits them in order once it settles', async () => {
    const { send, read, first, second, editor } = setup()
    send('A')
    send('B')
    const dom = editor.element!
    dom.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true })
    )

    second.resolve('b')
    first.resolve('a')
    await Promise.resolve()
    expect(read()).toBe('X')

    dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await vi.waitFor(() => expect(read()).toBe('abX'))
  })

  it('keeps a queued reference after the earlier paste without moving subsequent typing', async () => {
    const pending = Promise.withResolvers<string>()
    const editor = makeInput('X', {
      paste: ({ text }) =>
        text === 'reference'
          ? [
              {
                type: 'reference',
                reference: { key: 'stable-key', label: '@alice' }
              }
            ]
          : pending.promise
    })

    paste(editor.element!, 'A')
    paste(editor.element!, 'reference')
    editor.insert('t')
    pending.resolve('a')
    await Promise.resolve()

    expect(editor.snapshot.document.source).toBe('a' + embedded + 'tX')
    expect(editor.snapshot.selection).toEqual(selection.cursor(3))
  })

  it('counts a synchronous edit from a paste listener as later work for Undo', async () => {
    const { send, first, second, editor, read, signals } = setup()
    send('A')
    send('B')

    editor.onChange(({ origin }) => {
      if (origin === 'paste') editor.insert('t')
    })

    first.resolve('a')
    await Promise.resolve()
    expect(read()).toBe('atX')

    expect(editor.undo()).toBe(true)
    expect(read()).toBe('aX')
    expect(signals[1]?.aborted).toBe(false)
    expect(editor.undo()).toBe(true)
    expect(signals[1]?.aborted).toBe(true)
    second.resolve('b')
    await Promise.resolve()
    expect(read()).toBe('aX')
  })

  it('pauses ready pastes if the previous paste starts composition', async () => {
    const { send, first, second, editor, read } = setup()
    const dom = editor.element!
    send('A')
    send('B')

    editor.onChange(({ origin, current }) => {
      if (origin === 'paste' && current.document.source === 'aX') {
        dom.dispatchEvent(
          new CompositionEvent('compositionstart', { bubbles: true })
        )
      }
    })

    second.resolve('b')
    first.resolve('a')
    await Promise.resolve()
    expect(read()).toBe('aX')

    dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await vi.waitFor(() => expect(read()).toBe('abX'))
  })

  it('keeps a later pending paste ahead of a completed predecessor in the undo order', async () => {
    const { send, read, first, second, editor, signals } = setup()
    send('A')
    send('B')
    first.resolve('a')
    await Promise.resolve()

    const undo = new InputEvent('beforeinput', {
      inputType: 'historyUndo',
      bubbles: true,
      cancelable: true
    })
    editor.element!.dispatchEvent(undo)
    expect(undo.defaultPrevented).toBe(true)
    expect(signals[1]?.aborted).toBe(true)
    second.resolve('b')
    await Promise.resolve()
    expect(read()).toBe('aX')
  })

  it('keeps the file handoff bound to the starting draft when undo cancels the text', async () => {
    const pending = Promise.withResolvers<string>()
    const files = vi.fn()
    const editor = makeInput(
      'X',
      createClipboard({
        paste: () => pending.promise,
        files
      })
    )

    const snapshot = editor.snapshot
    const file = new File(['input'], 'test.txt')
    const event = new Event('paste', { bubbles: true, cancelable: true })

    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => 'plain text', files: [file] }
    })

    editor.element!.dispatchEvent(event)
    expect(files).toHaveBeenCalledWith({ files: [file], snapshot })
    expect(editor.undo()).toBe(true)
    pending.resolve('converted')
    await Promise.resolve()
    expect(editor.snapshot.document.source).toBe('X')
    expect(editor.redo()).toBe(false)
    expect(files).toHaveBeenCalledTimes(1)
  })

  it('hands off files before a synchronous body change and keeps the text if the file hook fails', () => {
    const onError = vi.fn()
    const error = new Error('attachment rejected')
    const events: string[] = []
    const editor = makeInput(
      'X',
      {
        files() {
          events.push('files')
          throw error
        }
      },
      onError
    )
    editor.onChange(change => events.push(change.origin))
    const event = new Event('paste', { bubbles: true, cancelable: true })

    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => 'body', files: [new File([], 'example')] }
    })

    editor.element!.dispatchEvent(event)
    expect(onError).toHaveBeenCalledExactlyOnceWith({
      operation: 'files',
      documentKey: undefined,
      cause: error
    })
    expect(events).toEqual(['files', 'paste'])
    expect(editor.snapshot.document.source).toBe('bodyX')
  })

  it('adds custom formats while retaining the plain display label on copy', () => {
    const editor = makeInput(
      embedded,
      createClipboard({
        copy({ text, data }) {
          data.setData('application/x-test', text.toUpperCase())
        }
      })
    )

    editor.setSelection(selection.range(0, 1))
    const data = { setData: vi.fn() }
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    editor.element!.dispatchEvent(event)
    expect(data.setData).toHaveBeenCalledWith('text/plain', '@alice')
    expect(data.setData).toHaveBeenCalledWith('application/x-test', '@ALICE')
  })

  it('uses the captured plain text for an async fallback after clipboard access ends', async () => {
    let payload = 'captured'
    const editor = makeInput(
      'X',
      createClipboard({ paste: async () => undefined })
    )

    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => payload, files: [] }
    })

    editor.element!.dispatchEvent(event)
    payload = ''
    await Promise.resolve()
    expect(editor.snapshot.document.source).toBe('capturedX')
  })

  it('reserves a paste started by an abort listener against the updated draft', async () => {
    const first = Promise.withResolvers<string>()
    const second = Promise.withResolvers<string>()
    const onError = vi.fn()
    const drafts: string[] = []
    const editor = makeInput(
      'X',
      {
        paste({ text, signal, snapshot }) {
          drafts.push(snapshot.document.source)

          if (text === 'first') {
            signal.addEventListener('abort', () =>
              paste(editor.element!, 'second')
            )

            return first.promise
          }

          return second.promise
        }
      },
      onError
    )

    editor.setSelection(selection.range(0, 1))
    paste(editor.element!, 'first')
    editor.insert('fresh')
    first.resolve('stale')
    second.resolve('!')
    await Promise.resolve()

    expect(editor.snapshot.document.source).toBe('fresh!')
    expect(drafts).toEqual(['X', 'fresh'])
    expect(onError).not.toHaveBeenCalled()
    expect(editor.undo()).toBe(true)
    expect(editor.snapshot.document.source).toBe('fresh')
  })

  it('discards a replacement when cancelling the previous paste opens another draft', () => {
    const convert = vi.fn()
    const editor = makeInput('aaa', {
      paste({ signal }) {
        convert()
        signal.addEventListener('abort', () => {
          editor.openDocument({ source: 'bbb' })
        })
        return convert.mock.calls.length === 1
          ? Promise.withResolvers<string>().promise
          : undefined
      }
    })

    editor.setSelection(selection.range(0, 1))
    paste(editor.element!, 'first')
    paste(editor.element!, 'second')

    expect(editor.snapshot.document.source).toBe('bbb')
    expect(convert).toHaveBeenCalledOnce()
    expect(editor.undo()).toBe(false)
  })

  it('lets the latest pending replacement own the selected range', async () => {
    const { send, read, first, second, editor, signals } = setup()
    editor.setSelection(selection.range(0, 1))
    send('A')
    send('B')
    expect(signals[0]?.aborted).toBe(true)
    first.resolve('a')
    second.resolve('b')
    await Promise.resolve()
    expect(read()).toBe('b')
  })

  it('keeps a reserved selection when intermediate replacements cancel out', async () => {
    const { editor, send, first, signals, read } = setup()
    editor.setSelection(selection.range(0, 1))
    send('A')

    editor.edit(edit => {
      edit.insert('temporary')
      edit.replace(selection.range(0, edit.snapshot.selection.head), 'X')
    })

    expect(editor.snapshot.selection).toEqual(selection.cursor(1))
    expect(signals[0]?.aborted).toBe(false)
    first.resolve('converted')
    await Promise.resolve()

    expect(read()).toBe('converted')
    expect(editor.undo()).toBe(true)
    expect(read()).toBe('X')
    expect(editor.undo()).toBe(false)
  })

  it('undoes later typing before cancelling the most recent pending paste', async () => {
    const { send, read, first, second, editor, signals } = setup()
    send('A')
    send('B')
    editor.insert('t')

    const undoKey = () =>
      editor.element!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'z',
          ctrlKey: true,
          bubbles: true,
          cancelable: true
        })
      )
    undoKey()
    expect(read()).toBe('X')
    expect(signals[1]?.aborted).toBe(false)
    undoKey()
    expect(signals[1]?.aborted).toBe(true)
    first.resolve('a')
    second.resolve('b')
    await Promise.resolve()
    expect(read()).toBe('aX')
    undoKey()
    expect(read()).toBe('X')
    editor.redo()
    expect(read()).toBe('aX')
  })
})
