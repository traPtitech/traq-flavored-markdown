import {
  type HtmlContent,
  type RenderHandlers,
  html
} from '@traq-flavored-markdown/core/renderer'
import { assertSynchronous } from '@traq-flavored-markdown/core/validation'
import {
  definitions,
  names
} from '@traq-flavored-markdown/plugin-commonmark/nodes'

import { codeLanguage } from '../semantics.js'
import type { CommonMarkHtmlOptions, ResolvedOptions } from './options.js'

type BlockOptions = ResolvedOptions<'rawHtml' | 'xhtmlOut' | 'isBlockSpacing'> &
  Pick<CommonMarkHtmlOptions, 'highlight'>

export function registerBlockHandlers(
  handlers: RenderHandlers,
  { highlight, rawHtml, xhtmlOut, isBlockSpacing }: BlockOptions
) {
  handlers.add(definitions.Paragraph, (_node, ctx) => {
    const content = ctx.renderChildren()

    return ctx.parent(definitions.ListItem) &&
      ctx.parent(definitions.List, 2)?.data.tight
      ? content
      : html.fragment(ctx.element('p', {}, content), '\n')
  })

  handlers.add(definitions.Heading, (node, ctx) =>
    html.fragment(
      ctx.element('h' + node.data.level, {}, ctx.renderChildren()),
      '\n'
    )
  )

  handlers.add(definitions.Blockquote, (_node, ctx) =>
    html.fragment(
      ctx.element('blockquote', {}, '\n', ctx.renderChildren()),
      '\n'
    )
  )

  handlers.add(definitions.List, (node, ctx) => {
    const { kind } = node.data
    const tag = kind.type === 'ordered' ? 'ol' : 'ul'
    const start =
      kind.type === 'ordered' && kind.start !== 1 ? kind.start : undefined

    return html.fragment(
      ctx.element(tag, { start }, '\n', ctx.renderChildren()),
      '\n'
    )
  })

  handlers.add(definitions.ListItem, (_node, ctx) => {
    const tight = ctx.parent(definitions.List)?.data.tight

    const content = ctx.renderChildren(children => {
      const parts: HtmlContent[] = []

      for (const [index, child] of children.entries()) {
        const { node } = child
        const newline =
          index === 0
            ? !(tight && node.kind === names.Paragraph)
            : tight &&
              children[index - 1]?.node.kind === names.Paragraph &&
              node.kind !== names.CodeBlock &&
              !isBlockSpacing(node)

        if (newline) parts.push('\n')
        parts.push(child.html)
      }

      return html.join(parts)
    })

    return html.fragment(ctx.element('li', {}, content), '\n')
  })

  handlers.add(definitions.CodeBlock, (node, ctx) => {
    const { fenced, info, literal } = node.data
    const language = fenced ? codeLanguage(info) : ''
    const highlighted = fenced ? highlight?.(literal, language) : undefined
    assertSynchronous(highlighted, 'Code highlighting must be synchronous')

    if (
      highlighted !== undefined &&
      (!highlighted ||
        highlighted.content === null ||
        highlighted.content === undefined ||
        [highlighted.language, highlighted.caption, highlighted.preClass].some(
          value => value !== undefined && typeof value !== 'string'
        ))
    ) {
      throw new TypeError('Invalid highlight result')
    }

    const name = highlighted ? highlighted.language : language
    const codeClass = name
      ? (highlighted ? 'lang-' : 'language-') + name
      : undefined
    const caption = highlighted?.caption
      ? html.element('cite', {}, highlighted.caption)
      : ''
    const code = html.element(
      'code',
      { class: codeClass },
      highlighted?.content ?? literal
    )

    return html.fragment(
      ctx.element('pre', { class: highlighted?.preClass }, caption, code),
      '\n'
    )
  })

  handlers.add(definitions.ThematicBreak, (_node, ctx) =>
    html.fragment(ctx.voidElement('hr', {}, xhtmlOut), '\n')
  )

  handlers.add(definitions.HtmlBlock, (node, ctx) =>
    rawHtml === 'passthrough'
      ? html.raw(node.data.literal)
      : html.fragment(ctx.element('p', {}, node.data.literal), '\n')
  )
}
