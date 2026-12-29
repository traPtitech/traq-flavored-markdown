import { expect, test } from 'bun:test'

import { createTextProjection, referencePlaceholder } from '../../src/index.js'

test('stored boundaries round-trip across adjacent references and literal placeholders', () => {
  const projection = createTextProjection([
    { type: 'text', text: '😀' + referencePlaceholder },
    { type: 'reference', reference: 1, originalSource: '@alice' },
    { type: 'reference', reference: 2, originalSource: '#room' },
    { type: 'text', text: '終' }
  ])

  expect(projection.source).toBe('😀' + referencePlaceholder + '@alice#room終')
  expect(projection.projectedText).toBe(
    '😀' + referencePlaceholder.repeat(3) + '終'
  )

  const offsets = [
    [0, 0],
    [2, 2],
    [3, 3],
    [4, 9],
    [5, 14],
    [6, 15]
  ] as const

  for (const [from, start] of offsets) {
    for (const [to, end] of offsets) {
      if (from > to) continue

      const stored = { from: start, to: end }
      expect(projection.toStoredRange({ from, to })).toEqual(stored)
      expect(projection.toProjectedRange(stored)).toEqual({ from, to })
    }
  }

  for (const to of [1, 4, 8, 10, 13, 16]) {
    expect(projection.toProjectedRange({ from: 0, to })).toBeUndefined()
  }

  expect(projection.toStoredRange({ from: 1, to: 2 })).toBeUndefined()
  expect(projection.toStoredRange({ from: 0, to: 7 })).toBeUndefined()
})

test('a projection captures its own spelling without freezing caller-owned parts', () => {
  const part = {
    type: 'reference' as const,
    reference: 1,
    originalSource: '@a'
  }
  const projection = createTextProjection([part])
  part.originalSource = '@changed'

  expect(projection.source).toBe('@a')
  expect(projection.parts[0]).toMatchObject({ originalSource: '@a' })
  expect(Object.isFrozen(projection.parts[0])).toBe(true)
  expect(() => createTextProjection([{ ...part, originalSource: '' }])).toThrow(
    TypeError
  )
})
