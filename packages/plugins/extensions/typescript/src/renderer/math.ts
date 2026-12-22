import {
  type Html,
  type RenderContext,
  html
} from '@traq-flavored-markdown/core/renderer'
import katex from 'katex'

type KatexElement = Parameters<typeof katex.render>[1]

export interface MathRendererOptions {
  output?: 'dom' | 'html'
  maxSize?: number
  macros?: Record<string, string>
}

type RenderMath = (
  tex: string,
  displayMode: boolean,
  ctx: RenderContext
) => Html

export interface DomMathRenderer extends RenderMath {
  onMount(host: {
    querySelectorAll(selector: string): ArrayLike<unknown>
  }): void
}

let nextId = 0

export function createMathRenderer(
  options?: MathRendererOptions & { output?: 'dom' }
): DomMathRenderer
export function createMathRenderer(
  options: MathRendererOptions & { output: 'html' }
): RenderMath
export function createMathRenderer({
  output = 'dom',
  maxSize = 100,
  macros
}: MathRendererOptions = {}): RenderMath | DomMathRenderer {
  const defaults = { ...macros }

  function settings(displayMode: boolean) {
    return {
      displayMode,
      output: 'html' as const,
      maxSize,
      trust: false,
      throwOnError: true,
      // A global macro definition must stay local to one expression and mount.
      macros: { ...defaults },
      strict: (code: string): 'ignore' | 'warn' =>
        code === 'unicodeTextInMathMode' ? 'ignore' : 'warn'
    }
  }

  const render: RenderMath = (tex, displayMode, ctx) => {
    const tag = displayMode ? 'p' : 'span'
    const classes = displayMode ? 'katex-block is-scroll' : undefined
    let node: Html

    if (output === 'dom') {
      node = ctx.element(tag, { class: classes, 'data-tfm-math': id }, tex)
    } else {
      try {
        const content = html.raw(
          katex.renderToString(tex, settings(displayMode))
        )
        node = displayMode
          ? ctx.element(tag, { class: classes }, content)
          : content
      } catch (error) {
        if (!(error instanceof katex.ParseError)) throw error

        node = ctx.element(
          tag,
          {
            class: displayMode
              ? 'katex-block katex-error is-scroll'
              : 'katex-error',
            title: String(error)
          },
          tex
        )
      }
    }

    return displayMode ? html.fragment(node, '\n') : node
  }

  if (output === 'html') return render

  // Find surviving placeholders after wrapping, omission and policy filtering.
  const id = String(++nextId)

  const onMount: DomMathRenderer['onMount'] = host => {
    const nodes = host.querySelectorAll('[data-tfm-math="' + id + '"]')

    for (const node of Array.from(nodes) as KatexElement[]) {
      const tex = node.textContent ?? ''

      try {
        katex.render(tex, node, settings(node.localName === 'p'))
      } catch (error) {
        if (!(error instanceof katex.ParseError)) throw error

        node.textContent = tex
        node.classList.add('katex-error')
        node.title = String(error)
      }
    }
  }

  return Object.assign(render, { onMount })
}
