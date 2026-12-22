import {
  type CreateEditorOptions,
  type Editor,
  createEditor
} from '@traq-flavored-markdown/editor'
import { markRaw, onScopeDispose } from 'vue'

export interface MarkdownEditorHandle<R = never> {
  readonly editor: Editor<R>
  focus(position?: 'end'): void
}

/** Own an editor for the lifetime of the enclosing Vue scope. */
export function useMarkdownEditor<R = never>(
  options: CreateEditorOptions<R> = {}
): Editor<R> {
  const editor = markRaw(createEditor(options))
  onScopeDispose(() => editor.dispose())
  return editor
}
