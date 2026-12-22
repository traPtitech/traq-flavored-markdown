import { definePlugin } from '@traq-flavored-markdown/core'

export const syntax = Object.freeze({
  core: definePlugin('commonmark/core'),
  html: definePlugin('commonmark/html')
})
