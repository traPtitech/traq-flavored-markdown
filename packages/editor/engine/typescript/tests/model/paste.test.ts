import { closeHistory, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { expect, it, vi } from 'vitest'

import { createController } from '../../src/internal/controller.js'
import { createDocumentLifetime } from '../../src/internal/documentLifetime.js'
import { checkedDocumentRange } from '../../src/internal/input/coordinates.js'
import { redoInput, undoInput } from '../../src/internal/input/history.js'
import { createPasteQueue } from '../../src/internal/input/paste.js'
import {
  type TestReference,
  encodeReference,
  referenceCodec
} from '../helpers/references.js'
import {
  createInputEditor,
  installInputEditorFixture,
  readSource
} from './fixture.js'

installInputEditorFixture()

function setup() {
  const editor = createInputEditor('X')
  const access = {
    editor: () => editor,
    readonly: () => false,
    isComposing: () => false
  }

  const lifetime = createDocumentLifetime()
  const controller = createController({
    ...access,
    editor,
    lifetime,
    singleLine: () => false,
    markdown: () => false,
    codec: referenceCodec
  })

  const pasteParts = vi.fn(controller.paste)
  const onError = vi.fn()
  const pastes = createPasteQueue<TestReference>({
    ...access,
    pasteParts,
    createRequest: lifetime.createRequest,
    captureError: () => onError
  })

  editor.on('transaction', ({ transaction, appendedTransactions }) => {
    const cancelled = pastes.map(transaction, appendedTransactions)
    controller.update(transaction, cancelled)
  })

  const { view } = editor
  return {
    view,
    pastes,
    pasteParts,
    onError,
    read: () => readSource(editor),
    undo: () => undoInput(view, pastes.undoPending)
  }
}

const caret = checkedDocumentRange({ from: 1, to: 1 })

it('undoes new typing before a pending paste even after the history discards old events', () => {
  const { view, pastes, read, undo } = setup()

  for (let i = 0; i < 120; i++) {
    view.dispatch(closeHistory(view.state.tr.insertText('x', 1)))
  }

  const before = read()
  const depth = undoDepth(view.state)
  const pending = Promise.withResolvers<string>()
  const convert = vi.fn((_signal: AbortSignal) => pending.promise)
  pastes.prepare(view, caret, 'paste', convert)

  view.dispatch(view.state.tr.insertText('t', 1))
  expect(undoDepth(view.state)).toBeLessThan(depth)
  expect(undo()).toBe(true)
  expect(read()).toBe(before)
  expect(convert.mock.calls[0]?.[0].aborted).toBe(false)
  expect(undo()).toBe(true)
  expect(convert.mock.calls[0]?.[0].aborted).toBe(true)
  expect(read()).toBe(before)
  pending.resolve('ignored')
})

it('re-encodes pasted references and redoes the committed result without invoking the handler again', async () => {
  const { view, pastes, read, undo } = setup()
  const reference = { key: 'new', label: 'example' }
  const convert = vi.fn(
    async () =>
      [
        { type: 'text', text: '[' },
        { type: 'reference', reference, originalSource: 'untrusted' },
        { type: 'text', text: ']' }
      ] as const
  )

  // @ts-expect-error Clipboard data cannot specify a stored spelling.
  pastes.prepare(view, caret, 'fallback', convert)
  await Promise.resolve()
  const expected = '[' + encodeReference(reference) + ']X'
  expect(read()).toBe(expected)
  expect(undo()).toBe(true)
  expect(read()).toBe('X')
  expect(redoInput(view)).toBe(true)
  expect(read()).toBe(expected)
  expect(convert).toHaveBeenCalledTimes(1)
})

it('leaves the selection and history intact when conversion produces no content', async () => {
  const { view, pastes, read } = setup()
  const range = checkedDocumentRange({ from: 1, to: 2 })
  const selection = TextSelection.create(view.state.doc, range.from, range.to)
  view.dispatch(view.state.tr.setSelection(selection))

  for (const empty of ['', [], [{ type: 'text', text: '' }]] as const) {
    pastes.prepare(view, range, 'fallback', () => empty)
    pastes.prepare(view, range, 'fallback', async () => empty)
    await Promise.resolve()
    expect(read()).toBe('X')
    expect(view.state.selection.eq(selection)).toBe(true)
    expect(undoDepth(view.state)).toBe(0)
    expect(pastes.undoPending()).toBe(false)
  }
})

it('keeps the following ready paste independent of errors while inserting a converted result', async () => {
  const { view, pastes, pasteParts, read, onError } = setup()
  const first = Promise.withResolvers<string>()
  const error = new Error('invalid reference')
  pastes.prepare(view, caret, 'A', () => first.promise)
  pastes.prepare(view, caret, 'B', () => undefined)
  pasteParts.mockImplementationOnce(() => {
    throw error
  })

  first.resolve('failed')
  await first.promise
  expect(onError).toHaveBeenCalledWith(error)
  expect(read()).toBe('BX')
})
