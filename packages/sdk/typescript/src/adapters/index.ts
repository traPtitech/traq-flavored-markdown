import { createHighlighter } from '@traq-flavored-markdown/plugin-commonmark/highlight'
import { createMathRenderer } from '@traq-flavored-markdown/plugin-extensions/math'

import type { HtmlRendererOptions } from '../traq/profile/options.js'

const highlight = createHighlighter({ preClass: 'traq-code traq-lang' })

const math = createMathRenderer()
const renderCondensed = createMathRenderer({
  maxSize: 1,
  macros: {
    '\\Huge': '',
    '\\huge': '',
    '\\LARGE': '',
    '\\Large': '',
    '\\large': ''
  }
})
const condensedMath = (tex: string) => renderCondensed(tex, false)

type DefaultAdapters = {
  code: {
    highlight: NonNullable<
      NonNullable<HtmlRendererOptions['code']>['highlight']
    >
  }
  math: { render: typeof math; renderCondensed: typeof condensedMath }
}

/** Heavy adapters are selected only by the default presentation entry point. */
export function withDefaultAdapters(options?: undefined): DefaultAdapters
export function withDefaultAdapters<T extends object>(
  options: T & HtmlRendererOptions
): Omit<T, 'code' | 'math'> & DefaultAdapters
export function withDefaultAdapters(
  options: HtmlRendererOptions | undefined
): HtmlRendererOptions & DefaultAdapters
export function withDefaultAdapters(
  options: HtmlRendererOptions = {}
): HtmlRendererOptions & DefaultAdapters {
  const customMath = options.math?.render

  return {
    ...options,
    code: { ...options.code, highlight: options.code?.highlight ?? highlight },
    math: {
      ...options.math,
      render: customMath ?? math,
      renderCondensed:
        options.math?.renderCondensed ??
        (customMath ? tex => customMath(tex, false) : condensedMath)
    }
  }
}
