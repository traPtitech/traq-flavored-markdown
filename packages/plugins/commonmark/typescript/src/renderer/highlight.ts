import { escapeHtml, renderAttributes } from '@traq-flavored-markdown/core/html'
import hljs from 'highlight.js'

import defaultSubset from './languages.js'

const noHighlightRe = /^(no-?highlight|plain|text)$/i

export interface HighlighterOptions {
  preClass?: string
  caption?: boolean
  /** Restrict auto detection, or use all registered languages with null. */
  autoLanguages?: readonly string[] | null
}

export const createHighlighter =
  ({
    preClass = '',
    caption = true,
    autoLanguages = defaultSubset
  }: HighlighterOptions = {}) =>
  (code: string, lang: string) => {
    const preAttributes = preClass
      ? renderAttributes([['class', preClass]])
      : ''
    const separator = caption ? lang.indexOf(':') : -1
    const langName = separator === -1 ? lang : lang.slice(0, separator)
    const langCaption = separator === -1 ? '' : lang.slice(separator + 1)
    const cite = langCaption
      ? '<cite>' + escapeHtml(langCaption) + '</cite>'
      : ''

    const result = hljs.getLanguage(langName)
      ? hljs.highlight(code, { language: langName })
      : noHighlightRe.test(langName)
        ? { value: escapeHtml(code), language: undefined }
        : hljs.highlightAuto(
            code,
            autoLanguages ? [...autoLanguages] : undefined
          )

    const codeAttributes = result.language
      ? renderAttributes([['class', 'lang-' + result.language]])
      : ''

    return {
      kind: 'block' as const,
      html:
        '<pre' +
        preAttributes +
        '>' +
        cite +
        '<code' +
        codeAttributes +
        '>' +
        result.value +
        '</code></pre>'
    }
  }
