import type { createMathRenderer as mathFactory } from '@traq-flavored-markdown/plugin-extensions/math'

import type {
  HtmlRendererOptions,
  MessageRendererOptions
} from '../profile/options.js'
import type { DomSerializer } from './dom.js'

export { dom, trustedHTML } from './dom.js'
export type {
  DomSerializer,
  HtmlPolicy,
  MountHook,
  MountedContent,
  MountTarget,
  RenderedContent
} from './dom.js'

type Options = HtmlRendererOptions<unknown> | MessageRendererOptions<unknown>
type Highlight = NonNullable<NonNullable<Options['code']>['highlight']>
type MathOptions = NonNullable<Options['math']>
type DefaultAdapters = {
  code: { highlight: Highlight }
  math: {
    render: NonNullable<MathOptions['render']>
    renderCondensed: NonNullable<MathOptions['renderCondensed']>
  }
}

function supportsMount(
  serialize: Options['serialize']
): serialize is DomSerializer<unknown> {
  return (
    !!serialize &&
    'onMount' in serialize &&
    typeof serialize.onMount === 'function'
  )
}

export function createPresentationAdapters({
  createHighlighter,
  createMathRenderer,
  mathOutput = 'dom'
}: {
  createHighlighter(options: { preClass: string }): Highlight
  createMathRenderer: typeof mathFactory
  /** Enable inline KaTeX markup when no DOM serializer is present (SSR). */
  mathOutput?: 'dom' | 'html'
}) {
  const highlight = createHighlighter({ preClass: 'traq-code traq-lang' })
  const condensed = {
    maxSize: 1,
    macros: {
      '\\Huge': '',
      '\\huge': '',
      '\\LARGE': '',
      '\\Large': '',
      '\\large': ''
    }
  }

  function withDefaultAdapters(options?: undefined): DefaultAdapters
  function withDefaultAdapters<T extends object>(
    options: T & Options
  ): Omit<T, 'code' | 'math'> & DefaultAdapters
  function withDefaultAdapters(
    options: Options | undefined
  ): Options & DefaultAdapters
  function withDefaultAdapters(
    options: Options = {}
  ): Options & DefaultAdapters {
    let { serialize } = options
    let render = options.math?.render
    let renderCondensed = options.math?.renderCondensed

    if (!render && supportsMount(serialize)) {
      const standard = createMathRenderer({ output: 'dom' })
      render = standard
      const mounted = serialize.onMount(standard.onMount)
      serialize = mounted

      if (!renderCondensed) {
        const inline = createMathRenderer({ output: 'dom', ...condensed })
        renderCondensed = (tex, ctx) => inline(tex, false, ctx)
        serialize = mounted.onMount(inline.onMount)
      }
    }

    if (!render) {
      if (mathOutput !== 'html') {
        throw new TypeError(
          "KaTeX requires dom() or explicit mathOutput: 'html'"
        )
      }

      render = createMathRenderer({ output: 'html' })
      const inline = createMathRenderer({ output: 'html', ...condensed })
      renderCondensed ??= (tex, ctx) => inline(tex, false, ctx)
    }

    const standard = render

    return {
      ...options,
      ...(serialize ? { serialize } : {}),
      code: {
        ...options.code,
        highlight: options.code?.highlight ?? highlight
      },
      math: {
        render: standard,
        renderCondensed:
          renderCondensed ?? ((tex, ctx) => standard(tex, false, ctx))
      }
    }
  }

  return withDefaultAdapters
}
