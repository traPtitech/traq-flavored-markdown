import type { EditorReferences } from '@traq-flavored-markdown/editor-core'

import type { EditorClipboard } from './clipboard.js'
import type { Editor, EditorErrorEvent, EditorMode } from './lifecycle.js'
import type {
  EditorChange,
  EditorDocumentInput,
  MarkdownServices
} from './state.js'
import type {
  SuggestionConfirmation,
  SuggestionQuery,
  SuggestionResult
} from './suggestions.js'

export interface CreateEditorOptions<R = never> {
  config?: EditorConfig<R>
  document?: EditorDocumentInput
  readonly?: boolean
  mode?: EditorMode
  singleLine?: boolean
  onError?(event: EditorErrorEvent): void
  onChange?(change: EditorChange<R>): void
}

export interface EditorSuggestions<R> {
  readonly duringComposition?:
    boolean | ((query: Omit<SuggestionQuery, 'signal'>) => boolean)
  query(
    input: SuggestionQuery
  ): SuggestionResult<R> | undefined | Promise<SuggestionResult<R> | undefined>
  /** Replace the default edit.replace(range, item.parts) in one undoable draft. */
  onConfirm?(confirmation: SuggestionConfirmation<R>): unknown
  /** Replaces the menu bindings. Unhandled keys reach the editor keymap. */
  readonly keymap?: EditorKeymap<R>
}

export interface EditorConfig<R = never> {
  readonly markdown?: MarkdownServices
  readonly references?: EditorReferences<R>
  readonly suggestions?: EditorSuggestions<R>
  readonly clipboard?: EditorClipboard<R>
  readonly keymap?: EditorKeymap<R>
}

export type EditorKeymap<R = never> = (
  event: KeyboardEvent,
  editor: Editor<R>
) => boolean

export function plainText<R>(): EditorReferences<R> {
  const missing = (): never => {
    throw new TypeError('Missing reference codec')
  }

  return { codec: { scan: () => [], encode: missing }, label: missing }
}

export function createEditorConfig<R = never>(
  options: EditorConfig<R> = {}
): EditorConfig<R> {
  const { markdown, references, suggestions, clipboard, keymap } = options

  return Object.freeze({
    ...(markdown && { markdown }),
    ...(references && { references }),
    ...(suggestions && { suggestions }),
    ...(clipboard && { clipboard }),
    ...(keymap && { keymap: keymap.bind(options) })
  })
}

export function createSuggestions<R = never>(
  options: EditorSuggestions<R>
): EditorSuggestions<R> {
  const { duringComposition, onConfirm, keymap } = options

  return Object.freeze({
    query: options.query.bind(options),
    ...(onConfirm && { onConfirm: onConfirm.bind(options) }),
    ...(keymap && { keymap: keymap.bind(options) }),
    ...(duringComposition !== undefined && {
      duringComposition:
        typeof duringComposition === 'function'
          ? duringComposition.bind(options)
          : duringComposition
    })
  })
}

export function createKeymap<R = never>(
  bindings: Readonly<Record<string, EditorKeymap<R>>>
): EditorKeymap<R> {
  const handlers = new Map(Object.entries(bindings))

  return (event, editor) => {
    const key = [
      event.ctrlKey && 'Ctrl',
      event.metaKey && 'Meta',
      event.altKey && 'Alt',
      event.shiftKey && 'Shift',
      event.key
    ]
      .filter(Boolean)
      .join('+')

    return handlers.get(key)?.(event, editor) ?? false
  }
}
