import { expect, it } from 'vitest'

import * as integration from '../src/prosemirror.js'

it('keeps the ProseMirror integration on a separate entry point', () => {
  expect(Object.keys(integration).sort()).toEqual([
    'analyzeEditorProbe',
    'editInput',
    'editorTextBetween',
    'getEditor'
  ])
})
