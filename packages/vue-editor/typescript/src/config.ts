import type { EditorConfig, EditorReferences } from './types.js'

export function plainText<R>(): EditorReferences<R> {
  return {
    parse: text => [{ type: 'text', text }],
    serialize(parts) {
      return parts
        .map(part => {
          if (part.type === 'reference') {
            throw new TypeError('Missing reference codec')
          }
          return part.text
        })
        .join('')
    },
    label() {
      throw new TypeError('Missing reference codec')
    }
  }
}

export function createEditorConfig<R = never>(
  options: EditorConfig<R> = {}
): EditorConfig<R> {
  return Object.freeze({ ...options })
}
