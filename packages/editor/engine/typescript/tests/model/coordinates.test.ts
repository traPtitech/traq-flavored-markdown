import { expect, expectTypeOf, it, onTestFinished, vi } from 'vitest'

import {
  type Editor,
  type EditorDocument,
  type EditorRange,
  type EditorSelection,
  type ProjectedRange,
  type ReferenceMatch,
  type StoredRange,
  type SuggestionResult,
  createEditor,
  referencePlaceholder,
  selection
} from '../../src/index.js'

function mount(source: string) {
  const encode = vi.fn((value: string) => `[[task:${value}]]`)
  const editor = createEditor<string>({
    document: { source },
    config: {
      references: {
        codec: {
          encode,
          *scan(text) {
            for (const match of text.matchAll(/\[\[task:(\d+)\]\]/g)) {
              yield {
                from: match.index,
                to: match.index + match[0].length,
                reference: String(Number(match[1]))
              }
            }
          }
        },
        label: value => `Task ${value}`,
        normalize: parts =>
          parts.flatMap((part, index) =>
            part.type === 'reference' && part.reference === '0'
              ? [{ index, text: 'done' }]
              : []
          )
      }
    }
  })

  onTestFinished(() => editor.dispose())
  editor.mount(document.createElement('div'))
  return { editor, encode }
}

it('accepts range literals and keeps typed coordinate spaces distinct', () => {
  expectTypeOf<EditorRange>().toExtend<StoredRange>()
  expectTypeOf<EditorRange>().toExtend<ProjectedRange>()
  expectTypeOf<StoredRange>().not.toExtend<ProjectedRange>()
  expectTypeOf<ProjectedRange>().not.toExtend<StoredRange>()
  expectTypeOf<EditorSelection>().not.toExtend<StoredRange>()
  expectTypeOf<ReferenceMatch<string>>().not.toExtend<ProjectedRange>()
  expectTypeOf<EditorDocument['toStoredRange']>()
    .parameter(0)
    .toEqualTypeOf<ProjectedRange>()
  expectTypeOf<EditorDocument['toProjectedRange']>()
    .parameter(0)
    .toEqualTypeOf<StoredRange>()
  expectTypeOf<Editor['replace']>().parameter(0).toEqualTypeOf<ProjectedRange>()
  expectTypeOf<
    SuggestionResult<string>['range']
  >().toEqualTypeOf<ProjectedRange>()
})

it('maps authored and adjacent references without interpreting literal placeholders', () => {
  const first = '[[task:0017]]'
  const second = '[[task:8]]'
  const end = 3 + first.length + second.length
  const { editor, encode } = mount(
    '😀 ' + first + second + '\r\n' + referencePlaceholder
  )

  editor.setSelection(selection.range(4, 3))
  const { document, selection: backward } = editor.snapshot
  expect(document.projectedText).toBe('😀 \uFFFC\uFFFC\r\n\uFFFC')
  expect(document.toStoredRange(backward)).toEqual({
    from: 3,
    to: 3 + first.length
  })
  expect(document.toStoredRange({ from: 4, to: 5 })).toEqual({
    from: 3 + first.length,
    to: end
  })
  expect(document.toProjectedRange({ from: end + 2, to: end + 3 })).toEqual({
    from: 7,
    to: 8
  })

  for (const range of [
    { from: 3, to: 4 },
    { from: 4, to: end },
    { from: end - 1, to: end - 1 }
  ]) {
    expect(document.toProjectedRange(range)).toBeUndefined()
  }

  const boundaries = [0, 2, 3, 4, 5, 6, 7, 8]
  for (const from of boundaries) {
    for (const to of boundaries) {
      if (from > to) continue
      const stored = document.toStoredRange({ from, to })!
      expect(Object.isFrozen(stored)).toBe(true)
      expect(document.toProjectedRange(stored)).toEqual({ from, to })
    }
  }

  expect(encode).not.toHaveBeenCalled()
})

it('undoes reference insertion and normalization as a single edit', () => {
  const { editor } = mount('abc')
  editor.setSelection(selection.range(3, 1))
  editor.insert({ type: 'reference', reference: '0' })

  expect(editor.snapshot.document.source).toBe('adone')
  expect(editor.undo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('abc')
  expect(editor.snapshot.selection).toEqual(selection.range(3, 1))
  expect(editor.undo()).toBe(false)
  expect(editor.redo()).toBe(true)
  expect(editor.snapshot.document.source).toBe('adone')
})

it('keeps coordinates of immutable snapshots through normalization and canonical insertion', () => {
  const { editor, encode } = mount('[[task:0]][[task:003]]')
  const previous = editor.snapshot.document
  expect(previous.source).toBe('done[[task:003]]')
  expect(previous.toProjectedRange({ from: 1, to: 3 })).toEqual({
    from: 1,
    to: 3
  })

  editor.replace({ from: 4, to: 5 }, { type: 'reference', reference: '3' })
  const current = editor.snapshot.document
  expect(current.source).toBe('done[[task:3]]')
  const range = { from: 4, to: 5 }
  expect(current.toStoredRange(range)).toEqual({
    from: 4,
    to: current.source.length
  })
  expect(previous.toStoredRange(range)).toEqual({
    from: 4,
    to: previous.source.length
  })
  expect(encode).toHaveBeenCalledTimes(1)
})

it('rejects invalid ranges and UTF-16 boundaries in either direction', () => {
  const { editor } = mount('😀')
  const { document } = editor.snapshot

  for (const range of [
    { from: -1, to: 0 },
    { from: 2, to: 0 },
    { from: 0, to: 3 },
    { from: 1, to: 1 },
    { from: 0, to: 1 },
    { from: 0.5, to: 2 },
    { from: NaN, to: 2 }
  ]) {
    expect(document.toStoredRange(range)).toBeUndefined()
    expect(document.toProjectedRange(range)).toBeUndefined()
  }
})
