import type { MarkdownFormat } from './formats.js'

export const renderMarkdownWidget = (
  format: Extract<MarkdownFormat, { kind: 'rendered-inline' }>,
  html: string
) => {
  const { replacement } = format
  const span = document.createElement('span')
  span.className = `markdown-input-${format.classSuffix} markdown-body`

  try {
    span.innerHTML = html
  } catch {
    span.textContent = replacement.text
  }

  return span
}
