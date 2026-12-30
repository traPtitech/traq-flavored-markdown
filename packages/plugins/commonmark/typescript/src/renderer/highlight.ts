import { html } from '@traq-flavored-markdown/core/renderer'
import hljs from 'highlight.js'

import defaultSubset from './languages.js'
import type { HighlightResult } from './options.js'

const plainTextLanguage = /^(no-?highlight|plain|text)$/i

export interface HighlighterOptions {
  preClass?: string
  caption?: boolean
  /** Restrict auto detection, or use all registered languages with null. */
  autoLanguages?: readonly string[] | null
}

export function createHighlighter({
  preClass = '',
  caption = true,
  autoLanguages = defaultSubset
}: HighlighterOptions = {}) {
  const languages = autoLanguages?.slice()

  function highlight(code: string, language: string) {
    if (hljs.getLanguage(language)) return hljs.highlight(code, { language })
    if (plainTextLanguage.test(language)) return

    return hljs.highlightAuto(code, languages)
  }

  return (code: string, info: string): HighlightResult => {
    const separator = caption ? info.indexOf(':') : -1
    const language = separator === -1 ? info : info.slice(0, separator)
    const label = separator === -1 ? '' : info.slice(separator + 1)
    const result = highlight(code, language)

    return {
      content: result ? html.raw(result.value) : code,
      ...(result?.language ? { language: result.language } : {}),
      ...(label ? { caption: label } : {}),
      ...(preClass ? { preClass } : {})
    }
  }
}
