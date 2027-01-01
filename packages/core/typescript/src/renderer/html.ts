import { assertSynchronous } from '../validation.js'

export type UrlPolicy = (destination: string) => boolean

export function evaluateUrlPolicy(
  policy: UrlPolicy,
  destination: string
): boolean {
  const decision = policy(destination)
  assertSynchronous(decision, 'URL policy must be synchronous')

  if (typeof decision !== 'boolean') {
    throw new TypeError('URL policy must return a boolean')
  }

  return decision
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;'
}

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, c => escapes[c] ?? c)

// Conservative defaults for standalone rendering. Applications can supply
// their own policies without changing how the shared parser recognizes links.
const linkProtocols = new Set([
  'http:',
  'https:',
  'mailto:',
  'ftp:',
  'tel:',
  'sms:',
  'geo:'
])

const imageProtocols = new Set(['http:', 'https:'])

function protocol(destination: string) {
  try {
    return new URL(destination, 'https://markdown.invalid').protocol
  } catch {
    return undefined
  }
}

export function validateLink(destination: string) {
  return linkProtocols.has(protocol(destination) ?? '')
}

export function validateImage(destination: string) {
  return imageProtocols.has(protocol(destination) ?? '')
}
