import type {
  EditorConfig,
  EditorKeymap,
  EditorReferences,
  EditorSuggestions
} from './types.js'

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
