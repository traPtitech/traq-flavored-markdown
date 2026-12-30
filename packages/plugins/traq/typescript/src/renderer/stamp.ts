import type { DeepReadonly } from '@traq-flavored-markdown/core'
import { validateImage as defaultImagePolicy } from '@traq-flavored-markdown/core/html'
import {
  type Html,
  type HtmlContent,
  type RenderContext,
  html
} from '@traq-flavored-markdown/core/renderer'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'
import type { Stamp as MutableStamp } from '@traq-flavored-markdown/plugin-traq/nodes'

import type { TraqHtmlOptions } from './types.js'

type Stamp = DeepReadonly<MutableStamp>
type Color = Exclude<Stamp['kind'], { type: 'normal' | 'user' }>

function swatch(kind: Color) {
  if (kind.type === 'hsl_color') {
    const fill = `hsl(${kind.hue}, ${kind.saturation}%, ${kind.lightness}%)`
    return { fill, label: `:${fill}:` }
  }

  const digits =
    kind.type === 'hex_color'
      ? kind.rgb.toString(16).padStart(6, '0')
      : kind.rgba.toString(16).padStart(8, '0')

  return { fill: '#' + digits, label: `:0x${digits}:` }
}

export function stampRenderer({
  resolveStamp,
  validateStampImage = defaultImagePolicy,
  xhtmlOut = false
}: TraqHtmlOptions) {
  return (stamp: Stamp, ctx: RenderContext): HtmlContent => {
    const {
      kind,
      effects: { size, animations }
    } = stamp
    const sizeClass = size === 'none' ? '' : ' ' + size
    const className = 'emoji message-emoji' + sizeClass
    const loop = animations.some(
      effect => effect === 'conga' || effect === 'conga-inv'
    )
    let content: Html
    let copy: Html | undefined

    if (kind.type === 'normal' || kind.type === 'user') {
      const resolved = resolveStamp?.(kind)
      assertSynchronous(resolved, 'Stamp resolution must be synchronous')

      if (!resolved) return stamp.literal

      const src = resolved.url.replace(/[\t\r\n]/g, encodeURIComponent)
      if (!ctx.allowsUrl(validateStampImage, src)) return stamp.literal

      const name = (kind.type === 'user' ? '@' : '') + kind.name
      content = ctx.voidElement(
        'img',
        {
          class: className,
          src,
          alt: `:${name}:`,
          title: `:${resolved.title ?? name}:`
        },
        xhtmlOut
      )

      if (loop) {
        copy = html.voidElement(
          'img',
          {
            class: className,
            src,
            alt: '',
            hidden: true,
            'aria-hidden': 'true'
          },
          xhtmlOut
        )
      }
    } else {
      const { fill, label } = swatch(kind)
      const rect = html.element('rect', { width: '100%', height: '100%', fill })
      content = ctx.element(
        'svg',
        { class: className, role: 'img', 'aria-label': label },
        html.element('title', {}, label),
        rect
      )

      if (loop) {
        copy = html.element(
          'svg',
          { class: className, hidden: true, 'aria-hidden': 'true' },
          rect
        )
      }
    }

    if (copy) {
      content = html.element('span', { class: 'emoji-loop' }, content, copy)
    }

    return animations.reduceRight(
      (child, effect, index) =>
        html.element(
          'span',
          {
            class: 'emoji-effect ' + effect + (index === 0 ? sizeClass : '')
          },
          child
        ),
      content
    )
  }
}
