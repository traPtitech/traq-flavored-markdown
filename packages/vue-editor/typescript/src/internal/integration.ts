import type { Editor } from '@tiptap/core'

import type { MarkdownEditorHandle } from '../types.js'

const editors = new WeakMap<HTMLElement, Editor>()

export function registerEditor(editor: Editor) {
  const element = editor.view.dom
  editors.set(element, editor)
  return () => editors.delete(element)
}

/** Advanced integrations can borrow the mounted editor for view-specific operations. */
export function getEditor(handle: Pick<MarkdownEditorHandle, 'element'>) {
  return handle.element ? editors.get(handle.element) : undefined
}
