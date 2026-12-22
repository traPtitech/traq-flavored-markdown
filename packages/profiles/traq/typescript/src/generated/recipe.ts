// Generated from the traQ v1 recipe. Do not edit.
import { Grammar } from '@traq-flavored-markdown/sdk'

export const v1 = Grammar.of(
  'traq/v1',
  ...[
    { plugin: 'commonmark/core' },
    { plugin: 'extensions/table' },
    { plugin: 'extensions/math' },
    { plugin: 'extensions/strikethrough' },
    { plugin: 'extensions/mark' },
    { plugin: 'traq/spoiler', variant: 'bang' },
    { plugin: 'traq/references' },
    { plugin: 'traq/stamp' },
    { plugin: 'extensions/linkify' },
    { plugin: 'traq/spacing' }
  ]
)
