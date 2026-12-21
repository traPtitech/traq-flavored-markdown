// Generated from the traQ v1 recipe. Do not edit.
import { Grammar } from '@traq-flavored-markdown/sdk'

export const v1 = new Grammar({
  plugins: [
    'commonmark/core',
    'extensions/table',
    'extensions/math',
    'extensions/strikethrough',
    'extensions/mark',
    'traq/spoiler',
    'traq/references',
    'traq/stamp',
    'extensions/linkify',
    'traq/spacing'
  ],
  before: [
    {
      phase: 'inline',
      rule: 'extensions/math/math',
      anchor: 'commonmark/core/code'
    },
    {
      phase: 'inline',
      rule: 'traq/spoiler/spoiler',
      anchor: 'commonmark/core/emphasis'
    },
    {
      phase: 'inline',
      rule: 'traq/spoiler/spoiler',
      anchor: 'extensions/strikethrough/strikethrough'
    },
    {
      phase: 'inline',
      rule: 'traq/spoiler/spoiler',
      anchor: 'extensions/mark/mark'
    },
    {
      phase: 'inline',
      rule: 'extensions/strikethrough/strikethrough',
      anchor: 'commonmark/core/emphasis'
    },
    {
      phase: 'inline',
      rule: 'extensions/mark/mark',
      anchor: 'commonmark/core/emphasis'
    },
    {
      phase: 'inline',
      rule: 'traq/references/json_reference',
      anchor: 'commonmark/core/link'
    },
    {
      phase: 'inline',
      rule: 'traq/stamp/stamp',
      anchor: 'commonmark/core/entity'
    },
    {
      phase: 'inline',
      rule: 'extensions/linkify/linkify',
      anchor: 'commonmark/core/entity'
    },
    {
      phase: 'block',
      rule: 'traq/spacing/blank',
      anchor: 'commonmark/core/blank'
    },
    {
      phase: 'block',
      rule: 'extensions/table/table',
      anchor: 'commonmark/core/fence'
    },
    {
      phase: 'block',
      rule: 'extensions/math/math',
      anchor: 'commonmark/core/fence'
    }
  ]
})
