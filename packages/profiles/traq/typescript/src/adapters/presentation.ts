import type {
  CondensedMathRenderer,
  Highlight,
  MathRenderer
} from '../profile/options.js'
import type { DomSerializer } from './dom.js'
import type { MountHook } from './mount.js'

interface MathOutputs {
  readonly html: MathRenderer
  readonly dom: {
    readonly render: MathRenderer
    readonly onMount: MountHook
  }
}

export interface PresentationFactories {
  createHighlighter(options: { preClass: string }): Highlight
  createMathRenderer(options?: {
    maxSize: number
    macros: Record<string, string>
  }): MathOutputs
}

interface AdapterOptions {
  readonly code: { readonly highlight: Highlight }
  readonly math: {
    readonly render: MathRenderer
    readonly renderCondensed: CondensedMathRenderer
  }
}

export interface PresentationAdapters {
  readonly html: AdapterOptions
  dom<T>(
    serialize: DomSerializer<T>
  ): AdapterOptions & { serialize: DomSerializer<T> }
}

function mathOptions(render: MathRenderer, compact: MathRenderer) {
  const renderCondensed: CondensedMathRenderer = (tex, ctx) =>
    compact(tex, false, ctx)
  return Object.freeze({ render, renderCondensed })
}

export function createPresentationAdapters({
  createHighlighter,
  createMathRenderer
}: PresentationFactories): PresentationAdapters {
  const code = Object.freeze({
    highlight: createHighlighter({ preClass: 'traq-code traq-lang' })
  })
  const standard = createMathRenderer()
  const condensed = createMathRenderer({
    maxSize: 1,
    macros: {
      '\\Huge': '',
      '\\huge': '',
      '\\LARGE': '',
      '\\Large': '',
      '\\large': ''
    }
  })

  const html = Object.freeze({
    code,
    math: mathOptions(standard.html, condensed.html)
  })
  const mountedMath = mathOptions(standard.dom.render, condensed.dom.render)

  function dom<T>(serialize: DomSerializer<T>) {
    return {
      code,
      math: mountedMath,
      serialize: serialize
        .onMount(standard.dom.onMount)
        .onMount(condensed.dom.onMount)
    }
  }

  return Object.freeze({ html, dom })
}
