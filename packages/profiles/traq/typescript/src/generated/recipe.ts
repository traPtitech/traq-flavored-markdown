// Generated from the traQ v1 recipe. Do not edit.
import { Grammar } from '@traq-flavored-markdown/sdk'

export const v1 = Grammar.of(
  'traq/v1',
  ...[
    { plugin: 'commonmark/core' },
    { plugin: 'commonmark/fence' },
    { plugin: 'commonmark/indented' },
    { plugin: 'commonmark/heading' },
    { plugin: 'commonmark/thematic' },
    { plugin: 'commonmark/quote' },
    { plugin: 'commonmark/list' },
    { plugin: 'commonmark/escape' },
    { plugin: 'commonmark/code' },
    { plugin: 'commonmark/emphasis' },
    { plugin: 'commonmark/link' },
    { plugin: 'commonmark/image' },
    { plugin: 'commonmark/autolink' },
    { plugin: 'commonmark/entity' },
    { plugin: 'commonmark/newline' },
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
