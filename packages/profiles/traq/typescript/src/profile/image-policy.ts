import type { UrlPolicy } from '@traq-flavored-markdown/core/html'

import type { ImageOptions } from './options.js'

const defaultDomains = [
  'libra.tokyotech.org',
  'user-images.githubusercontent.com',
  'git.trap.jp',
  'wiki.trapti.tech',
  'wiki.trap.jp',
  'md.trapti.tech',
  'md.trap.jp',
  'trap.jp',
  'traq-dev.tokyotech.org'
]

export function imagePolicy({
  validate,
  domains
}: ImageOptions = {}): UrlPolicy {
  if (validate !== undefined) {
    if (domains !== undefined) {
      throw new TypeError('Choose either images.validate or images.domains')
    }

    return validate
  }

  const allowed = new Set(domains ?? defaultDomains)

  return destination => {
    try {
      const url = new URL(destination)
      return url.protocol === 'https:' && allowed.has(url.hostname)
    } catch {
      return false
    }
  }
}
