import {
  type Html,
  type RenderContext,
  html
} from '@traq-flavored-markdown/core/renderer'
import katex from 'katex'

type KatexElement = Parameters<typeof katex.render>[1]

export interface MathRendererOptions {
  maxSize?: number
  macros?: Record<string, string>
}

type RenderMath = (
  tex: string,
  displayMode: boolean,
  ctx: RenderContext
) => Html

export interface MathAdapter {
  readonly html: RenderMath
  readonly dom: {
    readonly render: RenderMath
    onMount(host: {
      querySelectorAll(selector: string): ArrayLike<unknown>
    }): void
  }
}

let nextId = 0

export function createMathRenderer({
  maxSize = 100,
  macros
}: MathRendererOptions = {}): MathAdapter {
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

  function expression(tex: string, displayMode: boolean, ctx: RenderContext) {
    try {
      const content = html.raw(katex.renderToString(tex, settings(displayMode)))
      return displayMode
        ? ctx.element('p', { class: 'katex-block is-scroll' }, content)
        : content
    } catch (error) {
      if (!(error instanceof katex.ParseError)) throw error

      return ctx.element(
        displayMode ? 'p' : 'span',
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

  // Each adapter handles its own surviving placeholders after policy filtering.
  const id = String(++nextId)
  const placeholder: RenderMath = (tex, displayMode, ctx) =>
    ctx.element(
      displayMode ? 'p' : 'span',
      {
        class: displayMode ? 'katex-block is-scroll' : undefined,
        'data-tfm-math': id
      },
      tex
    )

  const onMount: MathAdapter['dom']['onMount'] = host => {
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

  return Object.freeze({
    html: withBlockBreak(expression),
    dom: Object.freeze({ render: withBlockBreak(placeholder), onMount })
  })
}

function withBlockBreak(render: RenderMath): RenderMath {
  return (tex, displayMode, ctx) => {
    const node = render(tex, displayMode, ctx)
    return displayMode ? html.fragment(node, '\n') : node
  }
}
