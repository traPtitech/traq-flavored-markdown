// Generated from Rust syntax declarations. Do not edit.
import { definePlugin, defineVariant } from '@traq-flavored-markdown/core'

const spoilerBase = definePlugin('traq/spoiler')

const spoilerDelimiters = Object.freeze({
  ['!!']: 'bang'
} as const)

export type SpoilerOptions = {
  readonly delimiter?: keyof typeof spoilerDelimiters
}

type SpoilerPlugin = typeof spoilerBase & {
  readonly variant?: (typeof spoilerDelimiters)[keyof typeof spoilerDelimiters]
}

function spoilerFactory({ delimiter }: SpoilerOptions = {}): SpoilerPlugin {
  if (delimiter === undefined) return spoilerBase

  if (
    typeof delimiter !== 'string' ||
    !Object.hasOwn(spoilerDelimiters, delimiter)
  ) {
    throw new TypeError('Unknown spoiler delimiter')
  }

  return defineVariant(spoilerBase, spoilerDelimiters[delimiter])
}

export const syntax = Object.freeze({
  stamp: definePlugin('traq/stamp'),
  references: definePlugin('traq/references'),
  spoiler: spoilerFactory,
  spacing: definePlugin('traq/spacing')
})
