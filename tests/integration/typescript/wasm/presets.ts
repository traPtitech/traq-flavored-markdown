import type { Plugin } from '@traq-flavored-markdown/core'
import { v1 } from '@traq-flavored-markdown/profile-traq'
import { Grammar } from '@traq-flavored-markdown/sdk'
import { file } from 'bun'

const commonmark: { order: string; plugins: Plugin[] } = await file(
  new URL(
    '../../../../packages/profiles/commonmark/recipes/commonmark.json',
    import.meta.url
  )
).json()

export const presets = {
  commonmark: Grammar.of(commonmark.order, ...commonmark.plugins),
  traq: { v1 }
}
