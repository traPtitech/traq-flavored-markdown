import { redo, undo } from '@tiptap/pm/history'
import { expect, it } from 'vitest'

import {
  contentToParts,
  documentProjection
} from '../../src/internal/input/document.js'
import { partsToProjectedText } from '../../src/projection.js'
import { corpusReference, markdownCorpus } from '../helpers/markdownCorpus.js'
import { normalizeSource } from '../helpers/markdownReferences.js'
import {
  parseInput,
  partsToDisplayText,
  serializeInput
} from '../helpers/references.js'
import {
  createInputEditor,
  installInputEditorFixture,
  readSource
} from './markdownFixture.js'

installInputEditorFixture()

it.each(markdownCorpus)(
  'preserves source, normalization and editor coordinates in corpus $name',
  ({ source }) => {
    const parts = parseInput(source)
    expect(serializeInput(parts)).toBe(source)
    partsToDisplayText(parts, () => '@renamed')
    expect(serializeInput(parts)).toBe(source)

    const normalized = normalizeSource(source)
    expect(normalizeSource(normalized)).toBe(normalized)

    const editor = createInputEditor(normalized)
    const { doc } = editor.state
    expect(doc.childCount).toBe(1)
    expect(doc.firstChild?.type.name).toBe('paragraph')

    const projection = documentProjection(doc)
    expect(documentProjection(doc)).toBe(projection)
    expect(projection.projectedText).toBe(
      partsToProjectedText(contentToParts(doc))
    )

    expect(documentProjection(doc).projectedText.length).toBe(
      doc.content.size - 2
    )
  }
)

it.each(['😀 ', '**bold** ', '> quote\n', 'line\r\n'])(
  'restores reference IDs and the selection through undo after %j',
  prefix => {
    const source = prefix + corpusReference
    const editor = createInputEditor(source)
    const position = editor.state.doc.content.size - 1
    editor.commands.setTextSelection(position)
    editor.commands.insertContent(' tail')

    expect(undo(editor.state, editor.view.dispatch)).toBe(true)
    expect(readSource(editor)).toBe(source)
    expect(editor.state.selection.from).toBe(position)
    expect(redo(editor.state, editor.view.dispatch)).toBe(true)
    expect(readSource(editor)).toBe(source + ' tail')
    expect(editor.state.selection.from).toBe(position + 5)
  }
)

it('converts a reference surrounded by code to text in the same undo step', () => {
  const editor = createInputEditor(corpusReference)
  const tr = editor.state.tr.insertText('`', 2).insertText('`', 1)
  editor.view.dispatch(tr)

  expect(readSource(editor)).toBe('`@alice`')

  undo(editor.state, editor.view.dispatch)

  expect(readSource(editor)).toBe(corpusReference)

  redo(editor.state, editor.view.dispatch)

  expect(readSource(editor)).toBe('`@alice`')
})
