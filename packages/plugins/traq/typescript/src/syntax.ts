import { definePlugin, defineVariant } from '@traq-flavored-markdown/core'

const spoiler = definePlugin('traq/spoiler')

export const syntax = Object.freeze({
  spoiler: Object.freeze({ ...spoiler, bang: defineVariant(spoiler, 'bang') }),
  references: definePlugin('traq/references'),
  stamp: definePlugin('traq/stamp'),
  spacing: definePlugin('traq/spacing')
})
