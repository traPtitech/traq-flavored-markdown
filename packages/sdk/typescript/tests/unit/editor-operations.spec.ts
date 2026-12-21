import { expect, test } from 'bun:test'

import { assertEditorRange, planLineBreak } from '../../src/editor/index.js'

test('only probes empty lines when planning a Markdown continuation', () => {
  for (const source of ['body', '- item', '']) {
    const calls: string[] = []

    planLineBreak(
      source,
      { from: source.length, to: source.length },
      {
        analyze(text) {
          calls.push(text)
          return { lines: [] }
        }
      }
    )

    expect(calls).toEqual(source ? [source] : ['', '\uFFFC'])
  }
})

test('UTF-16 ranges protect surrogate boundaries and include projected references', () => {
  const text = '猫😀\r\n\uFFFC'

  assertEditorRange(text, { from: 1, to: 3 })
  assertEditorRange(text, { from: 5, to: 6 })

  for (const [from, to] of [
    [-1, 0],
    [1, 2],
    [3, 1],
    [4, 7]
  ] as const) {
    expect(() => assertEditorRange(text, { from, to })).toThrow(RangeError)
  }
})
