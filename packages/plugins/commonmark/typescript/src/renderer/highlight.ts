import { html } from '@traq-flavored-markdown/core/renderer'
import hljs from 'highlight.js'

import defaultSubset from './languages.js'
import type { HighlightResult } from './options.js'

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
  (code: string, lang: string): HighlightResult => {
    const separator = caption ? lang.indexOf(':') : -1
    const langName = separator === -1 ? lang : lang.slice(0, separator)
    const langCaption = separator === -1 ? '' : lang.slice(separator + 1)

    const result = hljs.getLanguage(langName)
      ? hljs.highlight(code, { language: langName })
      : noHighlightRe.test(langName)
        ? undefined
        : hljs.highlightAuto(
            code,
            autoLanguages ? [...autoLanguages] : undefined
          )

    return {
      content: result ? html.raw(result.value) : code,
      ...(result?.language ? { language: result.language } : {}),
      ...(langCaption ? { caption: langCaption } : {}),
      ...(preClass ? { preClass } : {})
    }
  }
