import { escapeHtml, renderAttributes } from '@traq-flavored-markdown/core/html'
import type { ReadonlyNode } from '@traq-flavored-markdown/core/renderer'
import type { Reference } from '@traq-flavored-markdown/plugin-traq/nodes'

import type { TraqHtmlOptions } from './types.js'

export function renderReference(
  node: ReadonlyNode & { data: Reference },
  resolve: TraqHtmlOptions['resolveReference'],
  validateLink: (destination: string) => boolean,
  linkAttributes: Readonly<Record<string, string>>
) {
  const { type } = node.data
  const resolved = resolve?.(node.data)
  const label = resolved?.label ?? node.data.label
  const href = resolved?.href

  if (!href || !validateLink(href)) return escapeHtml(label)

  const cls = `message-${type}-link`

  return (
    '<a' +
    renderAttributes([
      ['href', href],
      ['class', resolved?.highlight ? `${cls}-highlight ${cls}` : cls],
      ...Object.entries(linkAttributes)
    ]) +
    '>' +
    escapeHtml(label) +
    '</a>'
  )
}
