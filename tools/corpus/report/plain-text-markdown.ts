import { decodeHTMLStrict } from 'entities'

import type { ClassificationId } from '../protocol/classification.ts'
import { resourceLabel } from './link-policy/destinations.ts'

const referenceJson = /!(?<reference>\{(?:[^{}"\\]|"(?:[^"\\]|\\.)*")*\})/
const resourceUrl =
  /https?:\/\/[^\s<>()[\]`]+?\/(?:files|messages)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g

const blockPrefix = /^ {0,3}(?<prefix>>[ \t]?|[-+*][ \t]+)(?=\S)/
const escape = /(?<escape>\\[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])/
const entity = /(?<entity>&(?:#[0-9]+|#[xX][a-fA-F0-9]+|[a-zA-Z][a-zA-Z0-9]+);)/

const rules = (patterns: RegExp[]) =>
  new RegExp(patterns.map(pattern => pattern.source).join('|'), 'gmu')

const markdown = rules([
  /^ {0,3}(?<fence>`{3,}|~{3,})[^`\r\n]*\r?\n(?<fencedCode>[\s\S]*?)^ {0,3}\k<fence>[ \t]*\r?$/,
  /^ {0,3}(?<heading>#{1,6}[ \t]+)(?=\S)/,
  blockPrefix,
  escape,
  /(?<!`)(?<ticks>`+)(?<code>[^`]+)\k<ticks>(?!`)/,
  referenceJson,
  /\[[^[\]`*~=!<>\r\n\\]+\]\((?<explicitUrl>https?:\/\/[^\s()<>]+)\)/,
  /<(?<angleUrl>(?:https?|ftp):\/\/[^\s<>]+)>/,
  /(?<![\w/\\])(?<bareUrl>(?:https?|ftp):\/\/[^\s<>()[\]`]+)/,
  /(?<!\*)(?<asterisks>\*{1,3})(?<emphasis>[^\s*](?:[^*\r\n]*?[^\s*])?)\k<asterisks>(?!\*)/,
  /(?<![\p{L}\p{N}_])(?<underscores>_{1,3})(?<underscoreEmphasis>[^\s_](?:[^_\r\n]*?[^\s_])?)\k<underscores>(?![\p{L}\p{N}_])/u,
  /(?<!~)~~(?<strike>[^\s~](?:[^~\r\n]*?[^\s~])?)~~(?!~)/,
  /(?<!=)==(?<mark>[^\s=](?:[^=\r\n]*?[^\s=])?)==(?![=])/,
  entity
])

const literalMarkup = rules([
  blockPrefix,
  escape,
  /(?<!`)(?<ticks>`+)(?<code>[^`\r\n]+)\k<ticks>(?!`)/,
  /(?<![*_~=`\\])(?<marker>\*\*?|__?|~~|==)(?<emphasis>[^\s*_~=`\\](?:[^*_~=`\\\r\n]*?[^\s*_~=`\\])?)\k<marker>(?![*_~=`])/,
  entity
])

const flattenLines = (value: string) => value.replaceAll('\n', ' ')
const collapseWhitespace = (value: string) =>
  value.replace(/\p{White_Space}+/gu, ' ').replace(/^ | $/g, '')

const unicodeWhitespace = /(?!\p{ASCII})\p{White_Space}/u

function referenceLabel(json: string) {
  let embedded: unknown

  try {
    embedded = JSON.parse(json)
  } catch {
    return undefined
  }

  if (
    !embedded ||
    typeof embedded !== 'object' ||
    !('id' in embedded) ||
    typeof embedded.id !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(embedded.id) ||
    !('type' in embedded)
  ) {
    return undefined
  }

  if (embedded.type === 'file') return '[添付ファイル]'
  if (embedded.type === 'message') return '[引用メッセージ]'

  if (
    typeof embedded.type === 'string' &&
    ['user', 'group', 'channel'].includes(embedded.type) &&
    'raw' in embedded &&
    typeof embedded.raw === 'string'
  ) {
    return embedded.raw
  }

  return undefined
}

function legacyProjection(source: string, origin?: string) {
  const expanded = source.includes('!{')
    ? source.replace(
        new RegExp(referenceJson.source, 'g'),
        (whole, json: string) => referenceLabel(json) ?? whole
      )
    : source

  if (!origin || !expanded.includes(origin)) return expanded

  return expanded.replace(resourceUrl, url => {
    const label = resourceLabel(url, origin)
    return label ? '[' + label + ']' : url
  })
}

function decodedUrl(url: string) {
  if (!/%[\da-f]{2}/i.test(url) || !URL.canParse(url)) return url

  try {
    return decodeURI(url.replaceAll('%25', '%2525'))
  } catch {
    return url
  }
}

function projectToken(
  token: string,
  groups: Record<string, string | undefined>,
  tags: Set<ClassificationId>,
  origin?: string
) {
  const {
    fencedCode,
    heading,
    prefix,
    escape,
    code,
    reference,
    explicitUrl,
    angleUrl,
    bareUrl,
    emphasis,
    underscoreEmphasis,
    strike,
    mark,
    entity
  } = groups

  if (reference !== undefined) return referenceLabel(reference) ?? token

  if (fencedCode !== undefined) {
    tags.add('text.markdown_fence')
    return fencedCode
  }

  if (heading !== undefined) {
    tags.add('text.markdown_heading')
    return ''
  }

  if (prefix !== undefined) {
    tags.add('text.markdown_blocks')
    return prefix.startsWith('>') ? '' : '• '
  }

  if (code !== undefined) {
    tags.add('text.markdown_code')
    const flattened = code.replace(/\r\n?|\n/g, ' ')
    return /^ .* $/.test(flattened) && /[^ ]/.test(flattened)
      ? flattened.slice(1, -1)
      : flattened
  }

  if (explicitUrl) {
    if (resourceLabel(explicitUrl, origin)) {
      tags.add('reference.plain_text_destination')
    }

    return token
  }

  const url = angleUrl ?? bareUrl
  if (url) {
    if (angleUrl && !URL.canParse(angleUrl)) return token

    if (angleUrl) tags.add('link.text_angle')
    const label = resourceLabel(url, origin)
    if (label) return '[' + label + ']'

    const decoded = decodedUrl(url)
    if (decoded !== url) tags.add('link.text_encoding')
    return decoded
  }

  const label = emphasis ?? underscoreEmphasis ?? strike ?? mark
  if (label !== undefined) {
    tags.add('text.markdown_emphasis')
    return label
  }

  const decoded = escape
    ? escape.slice(1)
    : entity
      ? decodeHTMLStrict(entity)
      : token

  if (decoded !== token) tags.add('text.markdown_escapes')
  return decoded
}

function verifyProjection(
  value: string,
  pattern: RegExp,
  after: string,
  origin?: string
) {
  const tags = new Set<ClassificationId>()
  const projected: string[] = []
  let offset = 0

  for (const match of value.matchAll(pattern)) {
    projected.push(
      value.slice(offset, match.index),
      projectToken(match[0], match.groups ?? {}, tags, origin)
    )

    offset = match.index + match[0].length
  }

  projected.push(value.slice(offset))
  const text = projected.join('')

  if (!tags.size) return undefined

  if (flattenLines(text) !== after) {
    if (collapseWhitespace(text) !== after) return undefined

    tags.add(
      unicodeWhitespace.test(text)
        ? 'text.unicode_whitespace'
        : 'text.whitespace'
    )
  }

  return { tags: [...tags], complete: true }
}

/** Require both full projections to match so ambiguous syntax remains reviewable. */
export function classifyPlainTextMarkdown(
  source: string,
  before: string,
  after: string,
  origin?: string
) {
  if (unicodeWhitespace.test(before) && collapseWhitespace(before) === after) {
    return {
      tags: ['text.unicode_whitespace'] satisfies ClassificationId[],
      complete: true
    }
  }

  if (!/[`*_~=\\&<>+%#-]/.test(source)) return undefined

  const legacy = legacyProjection(source, origin)
  const matchesLegacy = flattenLines(legacy) === before

  if (matchesLegacy) {
    const projected = verifyProjection(source, markdown, after, origin)
    if (projected) return projected
  } else if (flattenLines(source) !== before) {
    return undefined
  }

  // In the displayed legacy text, URL and resource notation can already be literal.
  if (!/^ {0,3}(?:`{3,}[^`\r\n]*|~{3,}[^\r\n]*)$/m.test(source)) {
    return verifyProjection(
      matchesLegacy ? legacy : source,
      literalMarkup,
      after,
      origin
    )
  }
}
