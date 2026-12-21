import { escapeAttribute, escapeText } from 'entities'
import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5'

import { type HtmlEdit, applyHtmlEdits } from '../edits.ts'
import { literalElements, rewriteElements } from '../html.ts'
import { resourceLabel } from '../link-policy/destinations.ts'

export const withoutWhitespace = (value: string) =>
  value.replace(/[ \t\r\n\f]/g, '')

export function colorSpelling(source: string, hsl: boolean) {
  return rewriteElements(source, (node, opening, body) => {
    const classes =
      node.attrs.find(a => a.name === 'class')?.value.split(/\s+/) ?? []

    const title = node.attrs.find(a => a.name === 'title')?.value ?? ''
    if (
      node.tagName !== 'i' ||
      !classes.includes('message-emoji') ||
      !/^:(?:0x[\da-f]+|hsl\([^)]*\)):$/i.test(title)
    ) {
      return undefined
    }

    const value = opening + body + '</i>'

    return hsl
      ? value.replace(/hsl\([^)]*\)/gi, match => match.replace(/\s+/g, ''))
      : value.replace(/(?:0x|#)[\da-f]+/gi, match => match.toLowerCase())
  })
}

export function withoutElements(source: string, names: readonly string[]) {
  let result = source

  for (let i = 0; i < 8; i++) {
    const next = rewriteElements(result, (node, _opening, body) =>
      names.includes(node.tagName) && !node.attrs.length ? body : undefined
    )
    if (next === undefined) return undefined
    if (next === result) return result

    result = next
  }

  return result
}

export function inlineImages(source: string) {
  return rewriteElements(source, (node, _opening, body) => {
    if (
      node.tagName !== 'a' ||
      !node.attrs.some(a => a.name === 'data-is-image' && a.value === '') ||
      node.attrs.some(a => !['href', 'title', 'data-is-image'].includes(a.name))
    ) {
      return undefined
    }

    const href = node.attrs.find(a => a.name === 'href')?.value
    if (href === undefined) return undefined

    const title = node.attrs.find(a => a.name === 'title')?.value

    return (
      '!<a href="' +
      escapeAttribute(href) +
      '" target="_blank" rel="nofollow noopener noreferrer"' +
      (title === undefined ? '' : ' title="' + escapeAttribute(title) + '"') +
      '>' +
      body +
      '</a>'
    )
  })
}

const explicitLinks =
  /(?<![\\!])\[((?:\\[^\r\n]|[^[\]`*~=!<>\r\n\\])+)\]\(((?:[^\s()<>]|\([^()\r\n]*\))+)\)/g

export function inlineResourceLabels(
  source: string,
  before: string,
  after: string,
  origin?: string
) {
  if (!origin || !before.includes('[[') || !source.includes(origin)) {
    return undefined
  }

  const labels = new Map<string, Set<string>>()

  for (const [, label, href] of source.matchAll(explicitLinks)) {
    if (!resourceLabel(href, origin)) continue

    const candidates = labels.get(href) ?? new Set<string>()
    candidates.add(label)
    labels.set(href, candidates)
  }

  if (!labels.size) return undefined

  return rewriteElements(before, (node, opening, body) => {
    if (node.tagName !== 'a') return undefined

    const href = node.attrs.find(attribute => attribute.name === 'href')?.value
    if (!href) return undefined

    const fallback = resourceLabel(href, origin)
    if (!fallback || body !== '[[' + fallback + ']]') return undefined

    const candidates = labels.get(href)
    if (candidates?.size !== 1) return undefined

    const [label] = candidates
    const replacement = opening + escapeText(label) + '</a>'
    return after.includes(replacement) ? replacement : undefined
  })
}

export function inlineResourceTails(
  source: string,
  before: string,
  after: string,
  origin?: string,
  multiline = false
) {
  if (
    !origin ||
    (!before.includes('[[引用メッセージ]]') &&
      !before.includes('[[添付ファイル]]'))
  ) {
    return
  }

  const tails = new Map<string, string | null>()
  for (const match of source.matchAll(explicitLinks)) {
    const [, label, href] = match
    if (!resourceLabel(href, origin)) continue

    const key = href + '\n' + escapeText(label)
    const rest = source.slice(match.index + match[0].length)
    const tail = /^[^`*~!<>[\]\\:]+/.exec(
      multiline ? rest : rest.split(/\r?\n/, 1)[0]
    )?.[0]

    if (!multiline && !tail?.trim()) continue

    tails.set(
      key,
      (multiline && tails.has(key)) || !tail ? null : escapeText(tail)
    )
  }

  if (!tails.size) return

  return rewriteElements(before, (node, opening, body) => {
    if (node.tagName !== 'a') return
    const href = node.attrs.find(attribute => attribute.name === 'href')?.value
    const start = node.sourceCodeLocation?.endOffset
    if (!href || start === undefined) return

    const tail = tails.get(href + '\n' + body)
    const anchor = opening + body + '</a>'
    const fallback = '[[' + resourceLabel(href, origin) + ']]'
    if (!multiline) {
      if (
        tail?.trim() &&
        before.startsWith(fallback, start) &&
        after.includes(anchor + tail)
      ) {
        return { start, end: start + fallback.length, value: tail }
      }
      return
    }

    const offset = after.indexOf(anchor)
    if (!tail || offset < 0 || after.indexOf(anchor, offset + 1) >= 0) return

    const oldText = /^[^<]*/.exec(before.slice(start))?.[0] ?? ''
    const newText =
      /^[^<]*/.exec(after.slice(offset + anchor.length))?.[0] ?? ''
    if (
      !oldText.includes(fallback) ||
      withoutWhitespace(newText) !== withoutWhitespace(tail)
    ) {
      return
    }

    const parts = oldText.split(fallback).map(withoutWhitespace)
    const target = withoutWhitespace(newText)
    if (
      !target.startsWith(parts[0]) ||
      !target.endsWith(parts[parts.length - 1])
    ) {
      return
    }

    let cursor = 0
    for (const part of parts) {
      const index = target.indexOf(part, cursor)
      if (index < 0) return
      cursor = index + part.length
    }

    return { start, end: start + oldText.length, value: newText }
  })
}

export function rewritePlainText(
  source: string,
  transform: (value: string) => string
) {
  let invalid = false

  const fragment = parseFragment(source, {
    sourceCodeLocationInfo: true,

    onParseError: () => {
      invalid = true
    }
  })

  if (invalid) return undefined

  const pending: DefaultTreeAdapterTypes.Node[] = [...fragment.childNodes]
  const edits: HtmlEdit[] = []

  for (let node = pending.pop(); node; node = pending.pop()) {
    if (
      'tagName' in node &&
      (literalElements.has(node.tagName) || ['a', 'i'].includes(node.tagName))
    ) {
      continue
    }

    if ('value' in node && node.sourceCodeLocation) {
      const { startOffset: start, endOffset: end } = node.sourceCodeLocation
      const value = transform(source.slice(start, end))
      if (value !== source.slice(start, end)) edits.push({ start, end, value })
    }

    if ('childNodes' in node) pending.push(...node.childNodes)
  }

  return applyHtmlEdits(source, edits)
}

export function stripDisallowedLinkDestinations(
  source: string,
  before: string,
  allowCodeLabels: boolean
) {
  if (!/\]\((?:javascript|file):/i.test(source)) return undefined

  const replacements = new Map<string, string>()

  for (const [, label, destination] of source.matchAll(explicitLinks)) {
    if (!/^(?:javascript|file):/i.test(destination)) continue

    const text = escapeText(
      label.replace(/\\([\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/g, '$1')
    )

    const notation = '[' + text + '](' + escapeText(destination) + ')'
    replacements.set(notation, text)
  }

  const codeLabels = new Map<string, string>()
  if (allowCodeLabels) {
    const links =
      /(?<![!\\])\[`([^`\r\n]+)`\]\(((?:javascript|file):[^\s()<>]*)\)/gi

    for (const [, label, destination] of source.matchAll(links)) {
      const code = '<code>' + escapeText(label) + '</code>'
      codeLabels.set('[' + code + '](' + escapeText(destination) + ')', code)
    }
  }

  if (!replacements.size && !codeLabels.size) return undefined

  const text = replacements.size
    ? rewritePlainText(before, value => {
        for (const [notation, text] of replacements) {
          value = value.replaceAll(notation, text)
        }

        return value
      })
    : before

  if (text === undefined || !codeLabels.size) return text

  return rewriteElements(
    text,
    node => {
      if (node.tagName !== 'code' || node.attrs.length) return undefined

      const location = node.sourceCodeLocation
      if (!location) return undefined

      const start = location.startOffset - 1
      if (start < 0 || text[start] !== '[') return undefined

      for (const [notation, code] of codeLabels) {
        if (text.startsWith(notation, start)) {
          return { start, end: start + notation.length, value: code }
        }
      }

      return undefined
    },
    { visitInlineCode: true }
  )
}
