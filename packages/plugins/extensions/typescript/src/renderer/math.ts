import { escapeHtml } from '@traq-flavored-markdown/core/html'
import katex from 'katex'

export interface MathRendererOptions {
  maxSize?: number
  macros?: Record<string, string>
}

export function createMathRenderer(options: MathRendererOptions = {}) {
  return (tex: string, displayMode: boolean): string => {
    const { macros, ...limits } = options

    try {
      const html = katex.renderToString(tex, {
        displayMode,
        output: 'html',
        maxSize: 100,
        ...limits,
        // A global macro definition in one expression must stay in that render.
        ...(macros ? { macros: { ...macros } } : {}),
        strict: code => (code === 'unicodeTextInMathMode' ? 'ignore' : 'warn')
      })

      return displayMode
        ? `<p class="katex-block is-scroll">${html}</p>\n`
        : html
    } catch (error) {
      if (!(error instanceof katex.ParseError)) throw error

      const tag = displayMode ? 'p' : 'span'

      const classes = displayMode
        ? 'katex-block katex-error is-scroll'
        : 'katex-error'

      return (
        `<${tag} class="${classes}" title="${escapeHtml(String(error))}">${escapeHtml(tex)}</${tag}>` +
        (displayMode ? '\n' : '')
      )
    }
  }
}
