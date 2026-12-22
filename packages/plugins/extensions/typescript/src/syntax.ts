import { definePlugin } from '@traq-flavored-markdown/core'

export const syntax = Object.freeze({
  math: definePlugin('extensions/math'),
  mark: definePlugin('extensions/mark'),
  strikethrough: definePlugin('extensions/strikethrough'),
  table: definePlugin('extensions/table'),
  linkify: definePlugin('extensions/linkify')
})
