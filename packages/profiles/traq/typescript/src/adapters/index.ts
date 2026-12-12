import type { HtmlRendererOptions } from '../traq/profile/options.js'

export function createPresentationAdapters({
  createHighlighter,
  createMathRenderer
}: {
  createHighlighter(options: {
    preClass: string
  }): NonNullable<NonNullable<HtmlRendererOptions['code']>['highlight']>
  createMathRenderer(options?: {
    maxSize?: number
    macros?: Record<string, string>
  }): (tex: string, displayMode: boolean) => string
}) {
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

  function withDefaultAdapters(options?: undefined): DefaultAdapters
  function withDefaultAdapters<T extends object>(
    options: T & HtmlRendererOptions
  ): Omit<T, 'code' | 'math'> & DefaultAdapters
  function withDefaultAdapters(
    options: HtmlRendererOptions | undefined
  ): HtmlRendererOptions & DefaultAdapters
  function withDefaultAdapters(
    options: HtmlRendererOptions = {}
  ): HtmlRendererOptions & DefaultAdapters {
    const customMath = options.math?.render

    return {
      ...options,
      code: {
        ...options.code,
        highlight: options.code?.highlight ?? highlight
      },
      math: {
        ...options.math,
        render: customMath ?? math,
        renderCondensed:
          options.math?.renderCondensed ??
          (customMath ? tex => customMath(tex, false) : condensedMath)
      }
    }
  }

  return withDefaultAdapters
}
