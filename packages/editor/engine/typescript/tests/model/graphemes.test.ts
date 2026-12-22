import { expect, it } from 'vitest'

import { adjacentPosition } from '../../src/internal/input/graphemes.js'
import { encodeReference } from '../helpers/references.js'
import { createInputEditor, installInputEditorFixture } from './fixture.js'

installInputEditorFixture()

it('visits each grapheme and reference once in both directions', () => {
  const token = encodeReference({ key: 'item', label: 'item' })
  const editor = createInputEditor(`e\u0301👩‍💻${token}あ`)
  const doc = editor.state.doc
  const positions = [1, 3, 8, 9, 10]

  for (const [index, position] of positions.entries()) {
    expect(adjacentPosition(doc, position, 1)).toBe(positions[index + 1])
    expect(adjacentPosition(doc, position, -1)).toBe(positions[index - 1])
  }

  editor.commands.clearContent()
  expect(adjacentPosition(editor.state.doc, 1, -1)).toBeUndefined()
  expect(adjacentPosition(editor.state.doc, 1, 1)).toBeUndefined()
})
