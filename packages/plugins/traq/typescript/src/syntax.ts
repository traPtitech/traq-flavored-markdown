import { definePlugin, defineVariant } from '@traq-flavored-markdown/core'

import { type SpoilerOptions, delimiters } from './generated/spoiler.js'

export type { SpoilerOptions }

const base = definePlugin('traq/spoiler')

type SpoilerPlugin = typeof base & {
  readonly variant?: (typeof delimiters)[keyof typeof delimiters]
}

function spoiler({ delimiter }: SpoilerOptions = {}): SpoilerPlugin {
  if (delimiter === undefined) return base

  if (typeof delimiter !== 'string' || !Object.hasOwn(delimiters, delimiter)) {
    throw new TypeError('Unknown spoiler delimiter')
  }

  return defineVariant(base, delimiters[delimiter])
}

export const syntax = Object.freeze({
  spoiler,
  references: definePlugin('traq/references'),
  stamp: definePlugin('traq/stamp'),
  spacing: definePlugin('traq/spacing')
})
