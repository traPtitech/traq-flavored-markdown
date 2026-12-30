import { Plugin } from '@tiptap/pm/state'

import { documentProjection } from './document.js'

export function assertSingleLine(source: string) {
  if (/[\r\n]/.test(source)) {
    throw new RangeError('Expected a single line of source text')
  }
}

export const asSingleLine = (text: string) => text.replace(/[\r\n]+/g, ' ')

// Reference codecs and normalization can change stored text independently of typing.
export const singleLinePlugin = () =>
  new Plugin({
    filterTransaction(transaction) {
      if (transaction.docChanged) {
        assertSingleLine(documentProjection(transaction.doc).source)
      }

      return true
    }
  })
