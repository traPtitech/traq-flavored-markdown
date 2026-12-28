// Generated from Rust grammar recipes. Do not edit.
import { Grammar } from '@traq-flavored-markdown/sdk'

export const minimal = Grammar.of('traq/v1', ...[{ plugin: 'commonmark/core' }])

export const commonmark = Grammar.of(
  'commonmark',
  ...[
    { plugin: 'commonmark/autolink' },
    { plugin: 'commonmark/code' },
    { plugin: 'commonmark/core' },
    { plugin: 'commonmark/emphasis' },
    { plugin: 'commonmark/entity' },
    { plugin: 'commonmark/escape' },
    { plugin: 'commonmark/fence' },
    { plugin: 'commonmark/heading' },
    { plugin: 'commonmark/html' },
    { plugin: 'commonmark/image' },
    { plugin: 'commonmark/indented' },
    { plugin: 'commonmark/link' },
    { plugin: 'commonmark/list' },
    { plugin: 'commonmark/newline' },
    { plugin: 'commonmark/quote' },
    { plugin: 'commonmark/thematic' }
  ]
)

export const v1 = Grammar.of(
  'traq/v1',
  ...[
    { plugin: 'commonmark/autolink' },
    { plugin: 'commonmark/code' },
    { plugin: 'commonmark/core' },
    { plugin: 'commonmark/emphasis' },
    { plugin: 'commonmark/entity' },
    { plugin: 'commonmark/escape' },
    { plugin: 'commonmark/fence' },
    { plugin: 'commonmark/heading' },
    { plugin: 'commonmark/image' },
    { plugin: 'commonmark/indented' },
    { plugin: 'commonmark/link' },
    { plugin: 'commonmark/list' },
    { plugin: 'commonmark/newline' },
    { plugin: 'commonmark/quote' },
    { plugin: 'commonmark/thematic' },
    { plugin: 'extensions/linkify' },
    { plugin: 'extensions/mark' },
    { plugin: 'extensions/math' },
    { plugin: 'extensions/strikethrough' },
    { plugin: 'extensions/table' },
    { plugin: 'traq/references' },
    { plugin: 'traq/spacing' },
    { plugin: 'traq/spoiler', variant: 'bang' },
    { plugin: 'traq/stamp' }
  ]
)
