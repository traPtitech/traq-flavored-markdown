import { redo, undo } from '@tiptap/pm/history'
import { createTraqReferences } from '@traq-flavored-markdown/editor-traq'
import { expect, it, onTestFinished, vi } from 'vitest'

import {
  createEditor,
  referencePlaceholder,
  selection
} from '../../src/index.js'
import { documentProjection } from '../../src/internal/input/document.js'
import { markdownParser, markdownServices } from '../helpers/markdown.js'
import { encodeReference, referenceCodec } from '../helpers/references.js'
import { createInputEditor, installInputEditorFixture } from './fixture.js'
import { configure } from './previewFixture.js'

installInputEditorFixture()

const references = createTraqReferences({ parser: markdownParser })
const authored = '!{ "id":"a", "raw":"@Alice", "type":"user" }'
const before = '😀 '
const after = ' and `' + authored + '` '
const prefix = before + authored + after
const padding = 'x'.repeat(65536 - new TextEncoder().encode(prefix).length)
const atLimit = prefix + padding
const oversized = atLimit + 'x'
const projected = before + referencePlaceholder + after + padding

function mount(source: string) {
  const editor = createEditor({
    document: { key: 'first', source },
    config: { markdown: markdownServices, references }
  })

  onTestFinished(() => editor.dispose())
  editor.mount(document.createElement('div'))
  return editor
}

it('recovers references and a backward selection in the shortening edit and its history', async () => {
  const editor = mount(oversized)
  const onError = vi.fn()
  editor.onError(onError)
  const initial = editor.snapshot
  expect(initial.document.source).toBe(oversized)
  expect(initial.document.projectedText).toBe(oversized)
  const inside = { from: before.length + 1, to: before.length + 2 }
  expect(initial.document.toProjectedRange(inside)).toEqual(inside)
  expect(initial.document.deferredReferences?.cause).toMatchObject({
    code: 'resource_limit'
  })
  expect(editor.analysis.status).toBe('failed')
  await Promise.resolve()

  expect(onError).toHaveBeenCalledExactlyOnceWith({
    operation: 'analysis',
    documentKey: 'first',
    cause: expect.objectContaining({ code: 'resource_limit' })
  })

  editor.edit(edit => {
    edit.delete({ from: atLimit.length, to: oversized.length })
    edit.setSelection(selection.range(prefix.length, before.length))
  })

  const recovered = editor.snapshot
  expect(recovered.document.source).toBe(atLimit)
  expect(recovered.document.projectedText).toBe(projected)
  expect(recovered.document.toProjectedRange(inside)).toBeUndefined()
  expect(recovered.document.toStoredRange(recovered.selection)).toEqual({
    from: before.length,
    to: prefix.length
  })
  expect(initial.document.toProjectedRange(inside)).toEqual(inside)
  expect(recovered.document.deferredReferences).toBeUndefined()
  expect(recovered.selection).toEqual(
    selection.range(before.length + 1 + after.length, before.length)
  )
  expect(editor.analysis.status).toBe('ready')

  expect(editor.undo()).toBe(true)
  expect(editor.snapshot).toEqual(initial)
  expect(editor.undo()).toBe(false)
  expect(editor.redo()).toBe(true)
  expect(editor.snapshot).toEqual(recovered)
  expect(editor.redo()).toBe(false)
})

it('preserves a deferred scan through source replacement, Undo and document changes', () => {
  const editor = mount(authored)
  expect(editor.snapshot.document.projectedText).toBe(referencePlaceholder)

  editor.replaceSource(oversized)
  expect(editor.snapshot.document.projectedText).toBe(oversized)
  editor.replaceSource(atLimit)
  expect(editor.snapshot.document.projectedText).toBe(projected)

  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.projectedText).toBe(oversized)
  editor.delete({ from: prefix.length, to: oversized.length })
  expect(editor.snapshot.document.source).toBe(prefix)
  expect(editor.snapshot.document.projectedText).toBe(
    before + referencePlaceholder + after
  )

  editor.openDocument({ key: 'second', source: oversized })
  expect(editor.snapshot.document.source).toBe(oversized)
  expect(editor.undo()).toBe(false)
  editor.delete({ from: atLimit.length, to: oversized.length })
  expect(editor.snapshot.document.projectedText).toBe(projected)
  expect(editor.snapshot.selection).toEqual(selection.cursor(projected.length))
})

it('keeps an inserted chip while recovering source references on both sides', () => {
  const editor = mount(oversized + authored)
  const inserted = { type: 'user', label: '@Bob', id: 'b' } as const

  editor.setSelection(selection.cursor(prefix.length))
  editor.insert({ type: 'reference', reference: inserted })
  const deferred = editor.snapshot.document
  expect(deferred.deferredReferences).toBeDefined()
  expect(
    deferred.toStoredRange({ from: prefix.length, to: prefix.length + 1 })
  ).toEqual({
    from: prefix.length,
    to: prefix.length + references.codec.encode(inserted).length
  })
  editor.delete({ from: prefix.length + 1, to: oversized.length + 1 })

  const { document } = editor.snapshot
  expect(document.source).toBe(
    prefix + references.codec.encode(inserted) + authored
  )
  expect(document.projectedText).toBe(
    before + referencePlaceholder + after + referencePlaceholder.repeat(2)
  )
  const chips = document.parts.filter(part => part.type === 'reference')
  expect(chips[1]?.reference).toBe(inserted)
})

it('waits for a composition edit to settle and groups recovery with that edit', () => {
  const source = encodeReference({ key: 'a', label: '@Alice' })
  const scan = vi.fn((text: string) =>
    text === source
      ? referenceCodec.scan(text)
      : ({ deferred: true, cause: new Error('too long') } as const)
  )
  const codec = { scan, encode: encodeReference }
  const editor = createInputEditor(source + 'x', { codec }, codec)

  configure(editor, { composing: true })
  configure(editor, { composing: false })
  expect(scan).toHaveBeenCalledTimes(1)

  configure(editor, { composing: true })
  editor.view.dispatch(
    editor.state.tr.delete(source.length + 1, source.length + 2)
  )
  expect(documentProjection(editor.state.doc).projectedText).toBe(source)
  expect(scan).toHaveBeenCalledTimes(1)

  configure(editor, { composing: false })
  expect(documentProjection(editor.state.doc).projectedText).toBe(
    referencePlaceholder
  )

  expect(undo(editor.state, editor.view.dispatch)).toBe(true)
  expect(documentProjection(editor.state.doc).projectedText).toBe(source + 'x')
  expect(redo(editor.state, editor.view.dispatch)).toBe(true)
  expect(documentProjection(editor.state.doc).projectedText).toBe(
    referencePlaceholder
  )

  expect(scan).toHaveBeenCalledTimes(2)
})

it('only retries explicitly deferred scans and propagates application failures', () => {
  const failure = new Error('codec failed')
  const scan = vi.fn((source: string) => {
    if (source === 'bad') throw failure
    if (source.length > 3) return { deferred: true, cause: failure } as const

    return [{ from: 0, to: 1, reference: 'a' }]
  })

  const editor = createEditor<string>({
    document: { source: 'abcd' },
    config: {
      references: {
        codec: { scan, encode: value => value },
        label: value => value
      }
    }
  })

  onTestFinished(() => editor.dispose())
  editor.mount(document.createElement('div'))
  editor.setSelection(selection.cursor(4))
  expect(scan).toHaveBeenCalledTimes(1)

  editor.replaceSource('abce')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('abcd')
  expect(scan).toHaveBeenCalledTimes(2)

  editor.delete({ from: 3, to: 4 })
  expect(editor.snapshot.document.projectedText).toBe(
    referencePlaceholder + 'bc'
  )
  editor.insert('d')
  expect(scan).toHaveBeenCalledTimes(3)

  const previous = editor.snapshot
  const onError = vi.fn()
  editor.onError(onError)
  expect(() => editor.replaceSource('bad')).toThrow(failure)
  expect(() => editor.openDocument({ source: 'bad' })).toThrow(failure)
  expect(onError).not.toHaveBeenCalled()
  expect(editor.snapshot).toBe(previous)
})
