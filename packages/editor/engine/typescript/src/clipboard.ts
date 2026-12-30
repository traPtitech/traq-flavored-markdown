import type {
  InsertionPart,
  StoredPart
} from '@traq-flavored-markdown/editor-core'

import type { EditorSnapshot } from './state.js'

export type PasteContent<R> = string | readonly InsertionPart<R>[] | undefined

export interface EditorClipboard<R = never> {
  /** The default display text is already on the clipboard. */
  copy?(input: {
    readonly parts: readonly StoredPart<R>[]
    readonly text: string
    readonly data: Pick<DataTransfer, 'setData'>
  }): void

  /** Read custom formats during the event. Returning undefined uses the captured plain text. */
  paste?(input: {
    readonly text: string
    readonly data: Pick<DataTransfer, 'getData' | 'types'>
    readonly snapshot: EditorSnapshot<R>
    readonly signal: AbortSignal
  }): PasteContent<R> | Promise<PasteContent<R>>

  /** File handling belongs to the original application draft, independently of the text. */
  files?(input: {
    readonly files: readonly File[]
    readonly snapshot: EditorSnapshot<R>
  }): void | Promise<void>
}

export function createClipboard<R = never>(
  clipboard: EditorClipboard<R>
): EditorClipboard<R> {
  const { copy, paste, files } = clipboard

  return Object.freeze({
    ...(copy && { copy: copy.bind(clipboard) }),
    ...(paste && { paste: paste.bind(clipboard) }),
    ...(files && { files: files.bind(clipboard) })
  })
}
