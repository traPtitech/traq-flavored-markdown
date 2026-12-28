// @vitest-environment node
import { expect, it, vi } from 'vitest'

import {
  type RenderedFormat,
  markdownLayout
} from '../../src/internal/markdown/formats.js'
import {
  type PreviewContext,
  caretAnchor,
  styledRanges,
  visibleWidgets
} from '../../src/internal/markdown/previewDisplay.js'
import { analyzeMarkdownSource } from '../helpers/markdown.js'

const layout = markdownLayout(analyzeMarkdownSource(':x:'))
const stamp = layout.replacements[0]!
const widget = { mount: vi.fn() }

function preview(...replacements: RenderedFormat[]): PreviewContext {
  return {
    focused: true,
    revealed: [],
    layout: { formats: replacements, replacements, syntax: [] }
  }
}

it('only hides nested widgets when their parent can be displayed', () => {
  const outer = { ...stamp, block: true, to: 9 }
  const inner = { ...stamp, from: 2, to: 5 }
  const context = preview(outer, inner)
  const caret = { from: 9, to: 9 }
  const resolve = vi.fn(() => widget)

  expect([...visibleWidgets(context, caret, resolve).keys()]).toEqual([outer])
  expect(resolve).toHaveBeenCalledOnce()

  const fallback = visibleWidgets(context, caret, format =>
    format === outer ? undefined : widget
  )

  expect([...fallback.keys()]).toEqual([inner])
})

it('reveals only the selected source and forgets the selection on blur', () => {
  const next = { ...stamp, from: 3, to: 6 }
  const context = preview(stamp, next)
  const range = { from: 1, to: 3 }

  expect([...visibleWidgets(context, range, () => widget).keys()]).toEqual([
    next
  ])

  expect(
    visibleWidgets({ ...context, focused: false }, range, () => widget).size
  ).toBe(2)
})

it('prefers the next widget at a shared caret boundary', () => {
  const context = preview(stamp, { ...stamp, from: 3, to: 6 })

  expect(caretAnchor(context, { from: 3, to: 3 })).toEqual({
    offset: 3,
    side: 1
  })

  expect(caretAnchor(context, { from: 6, to: 6 })).toEqual({
    offset: 6,
    side: -1
  })

  expect(caretAnchor(context, { from: 3, to: 6 })).toBeUndefined()
  expect(
    caretAnchor({ ...context, focused: false }, { from: 3, to: 3 })
  ).toBeUndefined()
})

it('excludes nested delimiters from text styles but keeps the full quote range', () => {
  const content = { from: 0, to: 8 }
  const base = { ...content, content, syntax: [], classSuffix: 'test' }
  const syntax = [
    { from: 0, to: 1 },
    { from: 3, to: 5 },
    { from: 7, to: 8 }
  ]

  expect(styledRanges({ ...base, kind: 'text-style' }, syntax)).toEqual([
    { from: 1, to: 3 },
    { from: 5, to: 7 }
  ])

  expect(
    styledRanges(
      { ...base, kind: 'container', container: { quoteDepth: 1, indent: 0 } },
      syntax
    )
  ).toEqual([content])
})
